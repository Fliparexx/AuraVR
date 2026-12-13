using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.WebSockets;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging;

namespace AuraVR.Server.Core;

public class TelemetrySnapshot
{
    public bool IsRunning { get; set; }
    public int ConnectedClients { get; set; }
    public double ActualFps { get; set; }
    public double EncodeMs { get; set; }
    public double Mbps { get; set; }
    public string EncoderName { get; set; } = "Inactivo";
    public bool HardwareEncoder { get; set; }
    public bool SteamVRDriverActive { get; set; }
    public bool SteamVRHasFrames { get; set; }
    public uint SteamVRWidth { get; set; }
    public uint SteamVRHeight { get; set; }
    public float YawDeg { get; set; }
    public float PitchDeg { get; set; }
    public float RollDeg { get; set; }
    public int ActiveWidth { get; set; }
    public int ActiveHeight { get; set; }
    public string LastClientIp { get; set; } = "-";
}

public partial class WebStreamingServer : IDisposable
{
    private readonly AppConfig _config;
    private readonly HeadTrackingProcessor _headTracker = new();
    private readonly CameraHandTracking _cameraHands = new();
    private readonly SpatialHeadTracking _spatialHead = new();
    private readonly MouseLookService _mouseLook = new();
    private readonly AudioStreamer _audioStreamer = new();
    private readonly ConcurrentDictionary<Guid, ClientSession> _clients = new();

    private WebApplication? _app;
    private CancellationTokenSource? _cts;
    private Thread? _captureThread;
    private ulong _windowHwnd;
    private volatile bool _running;
    private volatile bool _configDirty;
    private (VideoCodec Requested, VideoCodec Active)? _lastCodecPair;
    private readonly object _trackingLock = new();
    private Guid? _trackingClient;
    private long _keyFrameRequestedAt = -1000;

    // Telemetry counters
    private int _frameCountWindow;
    private long _bytesWindow;
    private double _lastEncodeMs;
    private readonly Stopwatch _telSw = Stopwatch.StartNew();
    private double _cachedFps;
    private double _cachedMbps;
    private float _lastYaw, _lastPitch, _lastRoll;
    private string _lastEncoderName = "Inactivo";
    private bool _lastHwEncoder;
    private bool _lastDriverActive;
    private ulong _lastDriverFrame;
    private uint _driverWidth, _driverHeight;
    private int _activeWidth, _activeHeight;
    private string _lastClientIp = "-";

    public event Action<string>? OnLog;

    private sealed class ClientSession
    {
        public Guid Id { get; } = Guid.NewGuid();
        public WebSocket Socket { get; }
        public string RemoteIp { get; }
        public bool IsLocal { get; }
        public bool UsesHttps { get; }
        public volatile bool VioPaired;
        public bool DetectionFrames;
        public volatile ViewerCodecs Codecs = ViewerCodecs.H264;
        private const int MaxPendingVideoFrames = 3;
        private readonly Queue<byte[]> _pendingVideo = new(MaxPendingVideoFrames);
        private bool _waitingForKeyFrame = true;
        private readonly object _videoLock = new();
        public readonly SemaphoreSlim VideoSignal = new(0, 1);
        public readonly ConcurrentQueue<byte[]> ControlOrAudioQueue = new();
        public readonly SemaphoreSlim SendLock = new(1, 1);
        public byte[]? PendingVioFrame;
        public byte[]? PendingVioStatus;

        public ClientSession(WebSocket socket, string remoteIp, bool isLocal, bool usesHttps)
        {
            Socket = socket;
            RemoteIp = remoteIp;
            IsLocal = isLocal;
            UsesHttps = usesHttps;
        }

        public bool EnqueueVideo(byte[] packet)
        {
            var codec = (VideoCodec)packet[0];
            var accepted = Codecs;
            // The capture thread may still be completing a frame after caps changed.
            if ((codec == VideoCodec.Hevc && (accepted & ViewerCodecs.Hevc) == 0) ||
                (codec == VideoCodec.Av1 && (accepted & ViewerCodecs.Av1) == 0) ||
                (codec == VideoCodec.H264 && (accepted & ViewerCodecs.H264) == 0)) return true;
            bool predictive = codec != VideoCodec.Jpeg;
            bool key = (packet[1] & 1) != 0;
            lock (_videoLock)
            {
                if (predictive && !key)
                {
                    if (_waitingForKeyFrame) return false;
                    if (_pendingVideo.Count == MaxPendingVideoFrames)
                    {
                        _waitingForKeyFrame = true;
                        _pendingVideo.Clear();
                        return false;
                    }
                }
                else
                {
                    // A JPEG or video keyframe is self-contained and supersedes older queued frames.
                    _waitingForKeyFrame = !predictive;
                    _pendingVideo.Clear();
                }
                _pendingVideo.Enqueue(packet);
            }
            WakeSender();
            return true;
        }

        public byte[]? DequeueVideo()
        {
            lock (_videoLock)
            {
                if (!_pendingVideo.TryDequeue(out var packet)) return null;
                if (_pendingVideo.Count != 0) WakeSender();
                return packet;
            }
        }

        public void WakeSender()
        {
            if (VideoSignal.CurrentCount == 0)
            {
                try { VideoSignal.Release(); } catch (SemaphoreFullException) { }
            }
        }
    }

    public WebStreamingServer(AppConfig config)
    {
        _config = config;
        _audioStreamer.OnAudioPcm16 += HandleAudioChunk;
    }

    public void SetTargetWindow(ulong hwnd)
    {
        _windowHwnd = hwnd;
        _configDirty = true;
    }

    public void NotifyConfigChanged()
    {
        _configDirty = true;
        lock (_trackingLock)
        {
            if (!VioAvailable) DisableVio();
            if (!CameraControllersAllowed)
            {
                _cameraHands.Reset();
                _vioHandClient = null;
                ClearVioFrames();
            }
            foreach (var client in _clients.Values) QueueVioStatus(client);
        }
        NotifyViewerSettingsChanged();
    }

    private bool CameraControllersAllowed => _config.AllowCameraControllers && _config.SourceMode == CaptureSourceMode.SteamVR;
    private bool VioAvailable => _body == null && _config.EnableSpatialTracking && _config.SourceMode == CaptureSourceMode.SteamVR;

    public void NotifyViewerSettingsChanged()
    {
        foreach (var client in _clients.Values)
            _ = SendLensConfigToClientAsync(client, _cts?.Token ?? CancellationToken.None);
    }

    public void RecenterView() => RecenterView(resetBodyAxes: false);

    private void RecenterView(bool resetBodyAxes)
    {
        lock (_trackingLock)
        {
            _headTracker.Recenter();
            StopLimbs();
            _body?.RecenterFromViewer(resetBodyAxes ? null : _lastBrowserGyro?.Rotation, TrackingNowMs);
            _spatialHead.Reset();
            _vioTimeline.Clear();
            _pendingVioFrame = null;
            _lastBrowserGyro = null;
            if (_vioClient.HasValue) ChangeVioState("initializing");
            _cameraHands.Reset(keepConnection: CameraControllersAllowed);
            _mouseLook.Reset();
        }
        Log(UiText.T("Vista recentrada."));
    }

    public TelemetrySnapshot GetTelemetry()
    {
        if (_telSw.ElapsedMilliseconds >= 500)
        {
            double sec = _telSw.Elapsed.TotalSeconds;
            _cachedFps = Interlocked.Exchange(ref _frameCountWindow, 0) / sec;
            _cachedMbps = (Interlocked.Exchange(ref _bytesWindow, 0) * 8.0 / 1_000_000.0) / sec;
            _telSw.Restart();
        }

        return new TelemetrySnapshot
        {
            IsRunning = _running,
            ConnectedClients = _clients.Count,
            ActualFps = _cachedFps,
            EncodeMs = _lastEncodeMs,
            Mbps = _cachedMbps,
            EncoderName = _lastEncoderName,
            HardwareEncoder = _lastHwEncoder,
            SteamVRDriverActive = _lastDriverActive,
            SteamVRHasFrames = _lastDriverFrame != 0,
            SteamVRWidth = _driverWidth,
            SteamVRHeight = _driverHeight,
            YawDeg = _lastYaw,
            PitchDeg = _lastPitch,
            RollDeg = _lastRoll,
            ActiveWidth = _activeWidth,
            ActiveHeight = _activeHeight,
            LastClientIp = _lastClientIp
        };
    }

    public Task StartAsync() => StartAsync((host, useTls) => host.ConfigureKestrel(k =>
    {
        k.Listen(IPAddress.Any, _config.HttpPort);
        k.Listen(IPAddress.Any, _config.HttpsPort, useTls);
    }));

    // Different transports can share the same TLS setup and application routes.
    internal async Task StartAsync(Action<IWebHostBuilder, Action<ListenOptions>> bind,
        string? certificateDirectory = null)
    {
        if (_running) return;
        NativeBridge.EnsureLoaded();
        _cts = new CancellationTokenSource();
        var ips = NetworkHelper.GetLocalNetworkOptions().Select(x => x.Ip).ToList();
        var cert = certificateDirectory == null
            ? NetworkHelper.GetOrCreateTlsCertificate(ips)
            : NetworkHelper.GetOrCreateTlsCertificate(ips, certificateDirectory);
        // Kestrel, the QR pin and the public download must refer to the same server
        // instance even when another instance refreshes the certificate on disk.
        var publicCertificate = cert.RawData;
        _vioPairing = new VioPairing(Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32)),
            Convert.ToHexStringLower(SHA256.HashData(publicCertificate)));

        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        bind(builder.WebHost, listen => listen.UseHttps(cert));

        _app = builder.Build();
        _app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(5) });

        var wwwroot = ResolveWwwRoot();
        var fileProvider = new PhysicalFileProvider(wwwroot);
        _app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = fileProvider });
        var fileTypes = new FileExtensionContentTypeProvider();
        fileTypes.Mappings[".task"] = "application/octet-stream";
        fileTypes.Mappings[".mjs"] = "text/javascript";
        fileTypes.Mappings[".wasm"] = "application/wasm";
        _app.UseStaticFiles(new StaticFileOptions { FileProvider = fileProvider, ContentTypeProvider = fileTypes });

        _app.MapGet("/cert/auravr.cer", (HttpContext ctx) =>
        {
            ctx.Response.Headers.CacheControl = "no-store";
            return Results.File(publicCertificate, "application/x-x509-ca-cert", "auravr.cer");
        });

        _app.MapGet("/api/info", (HttpContext context) =>
        {
            var auth = context.Request.Headers.Authorization.ToString();
            if (auth.Length > 0 && (!context.Request.IsHttps || !auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
                || !MatchesVioKey(auth[7..]))) return Results.StatusCode(StatusCodes.Status403Forbidden);
            return Results.Json(new { width = _config.TargetWidth, height = _config.TargetHeight,
                fps = _config.TargetFps, httpsPort = _config.HttpsPort });
        });

        _app.Map("/ws", HandleWebSocketAsync);
        _app.Map("/vio", HandleVioAsync);

        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            _running = true;
            _captureThread = new Thread(() => RunCapture(ready))
            {
                IsBackground = true,
                Priority = ThreadPriority.AboveNormal,
                Name = "AuraVR.CaptureEncode"
            };
            _captureThread.Start();
            await ready.Task;
            await _app.StartAsync(_cts.Token);
            if (_config.StreamAudio)
                _audioStreamer.Start();
        }
        catch
        {
            await StopAsync();
            throw;
        }

        Log($"{UiText.T("Servidor iniciado")}: HTTPS :{ _config.HttpsPort } | HTTP :{ _config.HttpPort } | {_config.TargetWidth}×{_config.TargetHeight} @ {_config.TargetFps} FPS");
    }

    public async Task StopAsync()
    {
        if (!_running) return;
        _running = false;
        StopLimbs();
        _vioPairing = null;
        _audioStreamer.Stop();

        try { _cts?.Cancel(); } catch { }
        if (_captureThread is { } captureThread)
        {
            await Task.Run(captureThread.Join).ConfigureAwait(false);
            _captureThread = null;
        }

        foreach (var kv in _clients)
        {
            kv.Value.Socket.Abort();
        }
        _clients.Clear();

        if (_app != null)
        {
            using var stopCts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            try { await _app.StopAsync(stopCts.Token).ConfigureAwait(false); } catch { }
            try { await _app.DisposeAsync().ConfigureAwait(false); } catch { }
            _app = null;
        }

        _cts?.Dispose();
        _cts = null;
        lock (_trackingLock)
        {
            _trackingClient = null;
            _headTracker.Reset();
            _spatialHead.Reset();
            _vioTimeline.Clear();
            _pendingVioFrame = null;
            ReleaseVioPublisher();
            _vioState = "idle";
            _lastBrowserGyro = null;
            _cameraHands.Reset();
            _mouseLook.Reset();
            _lastYaw = _lastPitch = _lastRoll = 0;
        }
        _lastEncoderName = "Inactivo";
        _lastCodecPair = null;
        _lastHwEncoder = false;
        _lastDriverActive = false;
        _lastDriverFrame = 0;
        _activeWidth = _activeHeight = 0;
        Log(UiText.T("Servidor VR detenido."));
    }

    private void ApplyNativeConfig()
    {
        var selected = VideoCodecs.Select(_config.Codec, _clients.Values.Select(c => c.Codecs));
        NativeBridge.AuraVR_Configure(
            (int)_config.SourceMode,
            _config.MonitorIndex,
            _windowHwnd,
            _config.TargetWidth,
            _config.TargetHeight,
            _config.TargetFps,
            Math.Clamp(_config.BitrateMbps, 10, AppConfig.MaxBitrateMbps) * 1_000_000,
            (int)_config.SbsMode,
            selected == VideoCodec.Jpeg ? 0 : (int)selected,
            _config.JpegQuality,
            _config.IpdMm / 1000f,
            _config.SteamVrFovDegrees,
            _config.SteamVrRenderScale);

        ReadNativeStatus();
    }

    private void ReadNativeStatus()
    {
        NativeBridge.AuraVR_GetDriverStatus(out var status);
        _lastEncoderName = status.EncoderName;
        _lastHwEncoder = status.UsingHardwareEncoder != 0;
        _lastDriverActive = status.DriverActive != 0;
        _lastDriverFrame = _lastDriverActive ? status.DriverFrameSeq : 0;
        _driverWidth = status.ActiveWidth;
        _driverHeight = status.ActiveHeight;
    }

    private void RunCapture(TaskCompletionSource ready)
    {
        bool initialized = false;
        try
        {
            initialized = NativeBridge.AuraVR_Init() != 0;
            if (!initialized)
                throw new InvalidOperationException(UiText.T("No se pudo inicializar DirectX 11 / Media Foundation."));
            ApplyNativeConfig();
            ready.SetResult();
            CaptureAndBroadcastLoop();
        }
        catch (Exception ex)
        {
            if (!ready.TrySetException(ex)) Log($"{UiText.T("Error de captura")}: {ex.Message}");
        }
        finally
        {
            if (initialized) NativeBridge.AuraVR_Shutdown();
        }
    }

    private void RequestKeyFrame()
    {
        long now = Environment.TickCount64;
        long previous = Interlocked.Read(ref _keyFrameRequestedAt);
        if (now - previous >= 250 && Interlocked.CompareExchange(ref _keyFrameRequestedAt, now, previous) == previous)
            NativeBridge.AuraVR_ForceKeyFrame();
    }

    private void CaptureAndBroadcastLoop()
    {
        byte[] encodeBuf = new byte[16 * 1024 * 1024];
        byte[] infoBuf = new byte[128];
        var frameSw = Stopwatch.StartNew();
        var encodeSw = new Stopwatch();
        bool prevAudioState = _config.StreamAudio;

        while (_running)
        {
            if (_configDirty)
            {
                _configDirty = false;
                ApplyNativeConfig();
                if (_config.StreamAudio != prevAudioState)
                {
                    prevAudioState = _config.StreamAudio;
                    if (prevAudioState) _audioStreamer.Start();
                    else _audioStreamer.Stop();
                }
            }

            if (_clients.IsEmpty)
            {
                ReadNativeStatus();
                Thread.Sleep(25);
                continue;
            }

            long frameInterval = TimeSpan.TicksPerSecond / Math.Clamp(_config.TargetFps, AppConfig.MinTargetFps, AppConfig.MaxTargetFps);
            frameSw.Restart();

            encodeSw.Restart();
            int res = NativeBridge.AuraVR_CaptureAndEncode(
                encodeBuf, encodeBuf.Length,
                out int outBytes, out int isKey, out int codec,
                out int outW, out int outH, infoBuf, infoBuf.Length);
            encodeSw.Stop();
            ReadNativeStatus();

            if (res == 0 && outBytes > 0)
            {
                var pair = (Requested: _config.Codec, Active: (VideoCodec)codec);
                if (_lastCodecPair != pair)
                {
                    _lastCodecPair = pair;
                    var active = VideoCodecs.Name(pair.Active);
                    var description = pair.Requested == pair.Active ? active : $"{VideoCodecs.Name(pair.Requested)} → {active}";
                    Log($"{UiText.T("Códec de Streaming:")} {description}");
                }
                _lastEncodeMs = encodeSw.Elapsed.TotalMilliseconds;
                _activeWidth = outW;
                _activeHeight = outH;

                // Packet header (10 bytes):
                // [0] = codec (1=H264, 2=JPEG, 4=HEVC, 5=AV1)
                // [1] = flags (bit0 = keyframe)
                // [2..3] = uint16 width
                // [4..5] = uint16 height
                // [6..9] = uint32 timestampMs
                byte[] pkt = new byte[10 + outBytes];
                pkt[0] = (byte)codec;
                pkt[1] = (byte)(isKey != 0 ? 1 : 0);
                BitConverter.TryWriteBytes(pkt.AsSpan(2, 2), (ushort)outW);
                BitConverter.TryWriteBytes(pkt.AsSpan(4, 2), (ushort)outH);
                long timestampMs = Stopwatch.GetElapsedTime(0).Ticks / TimeSpan.TicksPerMillisecond;
                BitConverter.TryWriteBytes(pkt.AsSpan(6, 4), unchecked((uint)timestampMs));
                Buffer.BlockCopy(encodeBuf, 0, pkt, 10, outBytes);

                foreach (var kv in _clients)
                {
                    if (!kv.Value.EnqueueVideo(pkt)) RequestKeyFrame();
                }

                Interlocked.Increment(ref _frameCountWindow);
                Interlocked.Add(ref _bytesWindow, pkt.Length);
            }
            long remaining = frameInterval - frameSw.Elapsed.Ticks;
            if (remaining > 0)
                NativeBridge.AuraVR_WaitFrameInterval(remaining);
        }
    }

    private void HandleAudioChunk(byte[] pcm16, int sampleRate, int channels)
    {
        if (!_running || !_config.StreamAudio || _clients.IsEmpty) return;

        // [0] = 0x03 (audio), [1] = channels, [2..5] = sampleRate, [6..] = PCM16
        byte[] pkt = new byte[6 + pcm16.Length];
        pkt[0] = 0x03;
        pkt[1] = (byte)channels;
        BitConverter.TryWriteBytes(pkt.AsSpan(2, 4), sampleRate);
        Buffer.BlockCopy(pcm16, 0, pkt, 6, pcm16.Length);

        foreach (var kv in _clients)
        {
            if (kv.Value.ControlOrAudioQueue.Count < 6)
            {
                kv.Value.ControlOrAudioQueue.Enqueue(pkt);
                kv.Value.WakeSender();
            }
        }
    }

    private async Task HandleWebSocketAsync(HttpContext context)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = 400;
            return;
        }
        // Reject web pages from other origins trying to subscribe to the local stream.
        if (context.Request.Headers.Origin.Count != 0 &&
            (!Uri.TryCreate(context.Request.Headers.Origin, UriKind.Absolute, out var origin) ||
             !string.Equals(origin.Authority, context.Request.Host.Value, StringComparison.OrdinalIgnoreCase) ||
             !string.Equals(origin.Scheme, context.Request.Scheme, StringComparison.OrdinalIgnoreCase)))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }

        using var ws = await context.WebSockets.AcceptWebSocketAsync();
        var ip = ClientAddress(context.Connection.RemoteIpAddress);
        _lastClientIp = ip;

        var session = new ClientSession(ws, ip, IsLoopback(context.Connection.RemoteIpAddress), context.Request.IsHttps);
        _clients[session.Id] = session;
        _configDirty = true;
        Log($"{UiText.T("Cliente VR conectado desde")} {ip}");

        // Force an immediate IDR keyframe & push current lens config
        using var loopCts = CancellationTokenSource.CreateLinkedTokenSource(_cts?.Token ?? CancellationToken.None, context.RequestAborted);
        try
        {
            RequestKeyFrame();
            await SendLensConfigToClientAsync(session, loopCts.Token);
            lock (_trackingLock) QueueVioStatus(session);
            var sendTask = ClientSendLoopAsync(session, loopCts.Token);
            var recvTask = ClientReceiveLoopAsync(session, loopCts.Token);
            var finished = await Task.WhenAny(sendTask, recvTask);
            // The send loop can end as soon as the peer closes. Let the receive loop acknowledge it.
            if (finished == sendTask && ws.State is WebSocketState.CloseReceived or WebSocketState.Closed)
                await recvTask;
            loopCts.Cancel();
            await Task.WhenAll(sendTask, recvTask);
        }
        finally
        {
            _clients.TryRemove(session.Id, out _);
            _configDirty = true;
            lock (_trackingLock)
            {
                if (_vioHandClient == session.Id)
                {
                    _vioHandClient = null;
                    _cameraHands.Reset(keepConnection: CameraControllersAllowed);
                }
                if (_trackingClient == session.Id)
                {
                    StopLimbs();
                    _trackingClient = null;
                    _headTracker.Reset();
                    _body?.ResetAxes();
                    _lastBrowserGyro = null;
                    _spatialHead.ClearGyro();
                    if (!_vioClient.HasValue)
                    {
                        _spatialHead.Reset();
                        _cameraHands.Reset(keepConnection: CameraControllersAllowed);
                    }
                    _mouseLook.Reset();
                }
            }
            Log($"{UiText.T("Cliente VR desconectado")} ({ip})");
        }
    }

    private async Task ClientSendLoopAsync(ClientSession session, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && session.Socket.State == WebSocketState.Open)
        {
            try
            {
                await session.VideoSignal.WaitAsync(100, ct);

                while (session.ControlOrAudioQueue.TryDequeue(out var auxPkt))
                {
                    await session.SendLock.WaitAsync(ct);
                    try
                    {
                        await session.Socket.SendAsync(auxPkt, WebSocketMessageType.Binary, true, ct);
                    }
                    finally { session.SendLock.Release(); }
                }

                var videoPkt = session.DequeueVideo();
                if (videoPkt != null)
                {
                    await session.SendLock.WaitAsync(ct);
                    try
                    {
                        await session.Socket.SendAsync(videoPkt, WebSocketMessageType.Binary, true, ct);
                    }
                    finally { session.SendLock.Release(); }
                }

                var vioStatus = Interlocked.Exchange(ref session.PendingVioStatus, null);
                var vioFrame = Interlocked.Exchange(ref session.PendingVioFrame, null);
                if (vioStatus != null || vioFrame != null)
                {
                    await session.SendLock.WaitAsync(ct);
                    try
                    {
                        if (vioStatus != null)
                            await session.Socket.SendAsync(vioStatus, WebSocketMessageType.Text, true, ct);
                        if (vioFrame != null)
                            await session.Socket.SendAsync(vioFrame, WebSocketMessageType.Binary, true, ct);
                    }
                    finally { session.SendLock.Release(); }
                }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception ex) { Log($"SendLoop error ({session.RemoteIp}): {ex.Message}"); break; }
        }
    }

    private async Task ClientReceiveLoopAsync(ClientSession session, CancellationToken ct)
    {
        byte[] buf = new byte[4096];
        while (!ct.IsCancellationRequested && session.Socket.State == WebSocketState.Open)
        {
            try
            {
                var res = await session.Socket.ReceiveAsync(buf, ct);
                if (res.MessageType == WebSocketMessageType.Close)
                {
                    await session.SendLock.WaitAsync(ct);
                    try
                    {
                        if (session.Socket.State == WebSocketState.CloseReceived)
                            await session.Socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "Ack", ct);
                    }
                    finally { session.SendLock.Release(); }
                    break;
                }

                if (!res.EndOfMessage) break;

                if (res.MessageType == WebSocketMessageType.Binary && (res.Count is 20 or 28) && buf[0] == 0x10)
                {
                    float qx = BitConverter.ToSingle(buf, 4);
                    float qy = BitConverter.ToSingle(buf, 8);
                    float qz = BitConverter.ToSingle(buf, 12);
                    float qw = BitConverter.ToSingle(buf, 16);
                    double sensorTimeMs = res.Count == 28 ? BitConverter.ToDouble(buf, 20) : double.NaN;

                    var input = new Quaternion(qx, qy, qz, qw);
                    if (input.LengthSquared() is not (>= 0.5f and <= 2f)) continue;
                    lock (_trackingLock)
                    {
                        if (_vioClient.HasValue && _config.SourceMode == CaptureSourceMode.SteamVR && !IsVioViewer(session))
                            continue;
                        _trackingClient ??= session.Id;
                        if (_trackingClient != session.Id) continue;
                        var pose = _headTracker.Update(input, _config.GyroSmoothing, _config.NeckModelEnabled, sensorTimeMs);
                        double now = TrackingNowMs;
                        _lastBrowserGyro = pose;
                        _lastBrowserGyroMs = now;
                        _spatialHead.AddGyro(pose.Rotation, now);
                        if (_config.SourceMode != CaptureSourceMode.SteamVR ||
                            !_spatialHead.HasPosition(now) && now - _lastNativeRotationMs > 120)
                        {
                            var view = _config.SourceMode == CaptureSourceMode.SteamVR
                                ? _body?.Apply(pose, now) ?? _spatialHead.Fallback(pose)
                                : new SpatialHeadSample(pose, pose, Vector3.Zero);
                            if (CameraControllersAllowed && !_vioClient.HasValue) _cameraHands.AddHeadPose(view.Camera, sensorTimeMs);
                            PublishHead(view, ageMicros: null);
                        }

                        if (_config.MouseLookEnabled && _config.SourceMode != CaptureSourceMode.SteamVR)
                            _mouseLook.ApplyHeadDelta(pose.DeltaYawDeg, pose.DeltaPitchDeg, _config.MouseLookSensitivity, _config.MouseLookInvertY);
                    }
                }
                else if (res.MessageType == WebSocketMessageType.Binary &&
                    res.Count is CameraHandTracking.LegacyPacketSize or CameraHandTracking.PacketSize && buf[0] == 0x11)
                {
                    lock (_trackingLock)
                    {
                        if (!CameraControllersAllowed) continue;
                        var packet = buf.AsSpan(0, res.Count);
                        if (buf[1] >= 2)
                        {
                            if (_vioHandClient == session.Id) ReceiveVioHands(packet);
                        }
                        else if (!_vioClient.HasValue && _trackingClient == session.Id)
                            _cameraHands.Receive(packet, relativeToHead: _body != null);
                    }
                }
                else if (res.MessageType == WebSocketMessageType.Text)
                {
                    var text = Encoding.UTF8.GetString(buf, 0, res.Count);
                    await HandleJsonControlAsync(session, text, ct);
                }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception ex) { Log($"{UiText.T("Error de recepción")} ({session.RemoteIp}): {ex.Message}"); break; }
        }
    }

    private static double TrackingNowMs => Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency);

    private void PublishHead(SpatialHeadSample view, uint? ageMicros)
    {
        var pose = view.Head;
        _lastYaw = pose.YawDeg;
        _lastPitch = pose.PitchDeg;
        _lastRoll = pose.RollDeg;
        if (ageMicros is uint age)
            NativeBridge.AuraVR_UpdatePoseAt(pose.Rotation.X, pose.Rotation.Y, pose.Rotation.Z, pose.Rotation.W,
                pose.Position.X, pose.Position.Y, pose.Position.Z,
                pose.AngularVelocity.X, pose.AngularVelocity.Y, pose.AngularVelocity.Z,
                view.LinearVelocity.X, view.LinearVelocity.Y, view.LinearVelocity.Z, age);
        else
            NativeBridge.AuraVR_UpdatePose(pose.Rotation.X, pose.Rotation.Y, pose.Rotation.Z, pose.Rotation.W,
                pose.Position.X, pose.Position.Y, pose.Position.Z,
                pose.AngularVelocity.X, pose.AngularVelocity.Y, pose.AngularVelocity.Z);
    }

    private async Task HandleJsonControlAsync(ClientSession session, string json, CancellationToken ct)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (!root.TryGetProperty("type", out var tProp)) return;
            var type = tProp.GetString();

            switch (type)
            {
                case "recenter":
                    lock (_trackingLock)
                    {
                        if (_trackingClient == session.Id ||
                            (!_trackingClient.HasValue && IsVioViewer(session)))
                            RecenterView();
                    }
                    break;
                case "vio-hands":
                    lock (_trackingLock)
                    {
                        session.DetectionFrames = root.TryGetProperty("detectionFrames", out var detection)
                            && detection.ValueKind == JsonValueKind.True;
                        if (root.TryGetProperty("enabled", out var enabled))
                            ConfigureVioHands(session, enabled.ValueKind == JsonValueKind.True);
                    }
                    break;
                case "request_keyframe":
                    RequestKeyFrame();
                    break;
                case "caps":
                    if (session.UsesHttps && !session.VioPaired && root.TryGetProperty("vioKey", out var vioKey) &&
                        vioKey.ValueKind == JsonValueKind.String && MatchesVioKey(vioKey.GetString()))
                    {
                        lock (_trackingLock)
                        {
                            session.VioPaired = true;
                            QueueVioStatus(session);
                        }
                    }
                    if (root.TryGetProperty("webcodecs", out _))
                    {
                        var supported = VideoCodecs.Parse(root);
                        if (session.Codecs != supported)
                        {
                            session.Codecs = supported;
                            _configDirty = true;
                        }
                    }
                    break;
                case "ping":
                    if (root.TryGetProperty("t", out var tVal))
                    {
                        object? handDelivery = null;
                        if (root.TryGetProperty("handStats", out var stats) && stats.ValueKind == JsonValueKind.True)
                        {
                            lock (_trackingLock)
                            {
                                if (CameraControllersAllowed && (_vioHandClient == session.Id ||
                                    (!_vioClient.HasValue && _trackingClient == session.Id)))
                                    handDelivery = new { count = _cameraHands.PublishedCount,
                                        mask = TrackingNowMs - _cameraHands.PublishedAtMs <= VioCaptureTimeline.MaxHandAgeMs
                                            ? _cameraHands.PublishedMask : 0, driverActive = _lastDriverActive };
                            }
                        }
                        var pong = JsonSerializer.SerializeToUtf8Bytes(new { type = "pong", t = tVal.GetDouble(), handDelivery });
                        await session.SendLock.WaitAsync(ct);
                        try
                        {
                            await session.Socket.SendAsync(pong, WebSocketMessageType.Text, true, ct);
                        }
                        finally { session.SendLock.Release(); }
                    }
                    break;
            }
        }
        catch { }
    }

    private async Task SendLensConfigToClientAsync(ClientSession session, CancellationToken ct)
    {
        if (session.Socket.State != WebSocketState.Open) return;
        try
        {
            await session.SendLock.WaitAsync(ct);
            try
            {
                if (session.Socket.State != WebSocketState.Open) return;
                var profile = AppConfig.LensProfiles.ElementAtOrDefault(_config.LensProfileIndex);
                var bytes = JsonSerializer.SerializeToUtf8Bytes(new
                {
                    type = "lens",
                    k1 = _config.LensK1,
                    k2 = _config.LensK2,
                    scale = _config.LensScale,
                    ipdMm = _config.IpdMm,
                    vOffset = _config.VerticalOffset,
                    chroma = _config.ChromaticAberration,
                    screenToLensMm = profile?.ScreenToLensMm ?? 0,
                    trayToLensMm = profile?.TrayToLensMm ?? 0,
                    lensFov = profile?.FieldOfViewDegrees ?? 0,
                    projectionFov = _config.SteamVrFovDegrees,
                    sharpness = Math.Clamp(_config.ViewerSharpness, 0, 100),
                    timestampedPose = true,
                    cameraControllers = CameraControllersAllowed,
                    cameraOpticalPosition = true,
                    spatialVio = VioAvailable,
                    spatialVioSupported = _config.SourceMode == CaptureSourceMode.SteamVR,
                    spatialVioHands = VioAvailable && (session.IsLocal || session.VioPaired) && CameraControllersAllowed,
                    width = _config.TargetWidth,
                    height = _config.TargetHeight,
                    fps = _config.TargetFps,
                    useH264 = _config.Codec != VideoCodec.Jpeg,
                    preferredCodec = (int)_config.Codec
                });
                await session.Socket.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
            }
            finally { session.SendLock.Release(); }
        }
        catch { }
    }

    private static string ResolveWwwRoot()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "wwwroot"),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "wwwroot")),
            Path.Combine(Environment.CurrentDirectory, "src", "AuraVR.Server", "wwwroot")
        };
        foreach (var c in candidates)
        {
            if (Directory.Exists(c)) return c;
        }
        var fallback = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        Directory.CreateDirectory(fallback);
        return fallback;
    }

    private void Log(string msg) => OnLog?.Invoke($"[{DateTime.Now:HH:mm:ss}] {msg}");

    public void Dispose()
    {
        StopAsync().GetAwaiter().GetResult();
        _audioStreamer.Dispose();
    }
}
