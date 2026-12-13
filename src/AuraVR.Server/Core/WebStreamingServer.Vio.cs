using System;
using System.Buffers;
using System.Net;
using System.Net.WebSockets;
using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;

namespace AuraVR.Server.Core;

public partial class WebStreamingServer
{
    // These fields are owned by _trackingLock. VIO leases are distinct from
    // browser streaming and its optional orientation/hand producer.
    private Guid? _vioClient;
    private Guid? _vioHandClient;
    private TaskCompletionSource<string>? _vioStopSignal;
    private string? _vioPublisherIp;
    private bool _vioUsesUsb;
    private volatile VioPairing? _vioPairing;
    private string _vioState = "idle";
    private readonly VioCaptureTimeline _vioTimeline = new();
    private (double CaptureMs, byte[] Packet)? _pendingVioFrame;
    private HeadPoseOutput? _lastBrowserGyro;
    private double _lastBrowserGyroMs;
    private double _lastNativeRotationMs = double.NegativeInfinity;
    private double _lastVioFrameStamp = double.NegativeInfinity;
    private double _lastVioFrameTime = double.NegativeInfinity;
    private double _vioCameraFps;

    private sealed record VioPairing(string Key, string CertificatePin);

    internal static bool IsLoopback(IPAddress? address) => address is not null &&
        IPAddress.IsLoopback(address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address);

    private static string ClientAddress(IPAddress? address) =>
        (address?.IsIPv4MappedToIPv6 == true ? address.MapToIPv4() : address)?.ToString() ?? "";

    public string BuildViewerPairingUrl(string httpsUrl, bool androidApp = false)
    {
        var pairing = _vioPairing;
        if (!_running || pairing is null ||
            !Uri.TryCreate(httpsUrl, UriKind.Absolute, out var viewer) || viewer.Scheme != Uri.UriSchemeHttps ||
            viewer.IsLoopback) return httpsUrl;
        if (androidApp) return $"auravr://connect?server={Uri.EscapeDataString(viewer.GetLeftPart(UriPartial.Authority))}&key={pairing.Key}&pin={pairing.CertificatePin}";
        return new UriBuilder(viewer) { Fragment = $"vio={pairing.Key}.{pairing.CertificatePin}" }.Uri.AbsoluteUri;
    }

    private bool MatchesVioKey(string? key)
    {
        var pairing = _vioPairing;
        return pairing is not null && key?.Length == pairing.Key.Length &&
            CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(pairing.Key));
    }

    private bool IsVioViewer(ClientSession session) => VioAvailable && _vioClient.HasValue &&
        (_vioUsesUsb ? session.IsLocal : session.VioPaired && session.RemoteIp == _vioPublisherIp);

    private async Task HandleVioAsync(HttpContext context)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }
        // USB uses the local ADB tunnel. Wi-Fi pairs the native app over TLS.
        // Ordinary pages can subscribe through /ws but cannot publish camera or pose packets here.
        var authorization = context.Request.Headers.Authorization.ToString();
        bool usb = IsLoopback(context.Connection.RemoteIpAddress);
        bool paired = context.Request.IsHttps && authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) &&
            MatchesVioKey(authorization[7..]);
        if (context.Request.Headers.ContainsKey("Origin") || (!usb && !paired))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }

        var id = Guid.NewGuid();
        var stopSignal = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_trackingLock)
        {
            if (_running && _config.SourceMode == CaptureSourceMode.SteamVR && !VioAvailable)
            {
                context.Response.StatusCode = StatusCodes.Status423Locked;
                return;
            }
            if (!_running || _config.SourceMode != CaptureSourceMode.SteamVR || _vioClient.HasValue)
            {
                context.Response.StatusCode = StatusCodes.Status409Conflict;
                return;
            }
            _vioClient = id;
            _vioStopSignal = stopSignal;
            _vioUsesUsb = usb;
            _vioPublisherIp = ClientAddress(context.Connection.RemoteIpAddress);
            if (_trackingClient is Guid tracking && _clients.TryGetValue(tracking, out var viewer) && !IsVioViewer(viewer))
            {
                _trackingClient = null;
                _headTracker.Reset();
                _lastBrowserGyro = null;
                _spatialHead.ClearGyro();
            }
            _spatialHead.BeginSource();
            _lastNativeRotationMs = double.NegativeInfinity;
            ClearVioFrames();
            _cameraHands.Reset(keepConnection: CameraControllersAllowed);
            ChangeVioState("initializing");
        }

        try
        {
            using var socket = await context.WebSockets.AcceptWebSocketAsync();
            using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(
                _cts?.Token ?? CancellationToken.None, context.RequestAborted);
            var watchdog = WatchVioAsync(id, lifetime.Token);
            var receiving = ReceiveVioAsync(id, socket, lifetime.Token);
            try
            {
                var finished = await Task.WhenAny(receiving, stopSignal.Task);
                if (finished == stopSignal.Task)
                {
                    await CloseVioAsync(socket, WebSocketCloseStatus.PolicyViolation, await stopSignal.Task, lifetime.Token);
                    // Let the publisher acknowledge the close before canceling its pending receive.
                    try { await receiving.WaitAsync(TimeSpan.FromSeconds(1), lifetime.Token); }
                    catch (TimeoutException) { }
                }
                else
                    await CloseVioAsync(socket, await receiving, null, lifetime.Token);
            }
            finally
            {
                lifetime.Cancel();
                try { await receiving; }
                catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
                finally { await watchdog; }
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException error) { Log($"{UiText.T("Conexión VIO cerrada")} ({error.WebSocketErrorCode})."); }
        finally
        {
            lock (_trackingLock)
            {
                if (_vioClient == id)
                {
                    ReleaseVioPublisher();
                    LoseVioPosition("idle", TrackingNowMs);
                }
            }
        }
    }

    // Only the connection handler can send a close frame, including a user disabling tracking during a read.
    private static async Task CloseVioAsync(WebSocket socket, WebSocketCloseStatus status, string? reason,
        CancellationToken token)
    {
        if (socket.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) return;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(1));
        await socket.CloseOutputAsync(status, reason, deadline.Token);
    }

    private async Task<WebSocketCloseStatus> ReceiveVioAsync(Guid id, WebSocket socket, CancellationToken token)
    {
        var buffer = ArrayPool<byte>.Shared.Rent(VioCaptureTimeline.MaxPacketSize);
        try
        {
            while (!token.IsCancellationRequested && socket.State is WebSocketState.Open or WebSocketState.CloseSent)
            {
                int count = 0;
                WebSocketReceiveResult received;
                do
                {
                    var dest = new ArraySegment<byte>(buffer, count, VioCaptureTimeline.MaxPacketSize - count);
                    received = await socket.ReceiveAsync(dest, token);
                    if (received.MessageType == WebSocketMessageType.Close) return WebSocketCloseStatus.NormalClosure;
                    count += received.Count;
                    if (count == VioCaptureTimeline.MaxPacketSize && !received.EndOfMessage)
                        return WebSocketCloseStatus.MessageTooBig;
                } while (!received.EndOfMessage);

                if (received.MessageType != WebSocketMessageType.Binary || count == 0) continue;
                lock (_trackingLock)
                {
                    if (_vioClient != id || !VioAvailable) continue;
                    HandleVioPacket(buffer.AsSpan(0, count), TrackingNowMs);
                }
            }
            return WebSocketCloseStatus.NormalClosure;
        }
        finally { ArrayPool<byte>.Shared.Return(buffer); }
    }

    private void ReleaseVioPublisher()
    {
        _vioClient = _vioHandClient = null;
        _vioPublisherIp = null;
        _vioStopSignal = null;
        _lastNativeRotationMs = double.NegativeInfinity;
    }

    private void DisableVio()
    {
        if (!_vioClient.HasValue && !_spatialHead.HasReference) return;

        var reason = _config.SourceMode == CaptureSourceMode.SteamVR
            ? "6DoF desactivado en Windows" : "Activa el modo SteamVR en Windows";
        _vioStopSignal?.TrySetResult(reason);
        ReleaseVioPublisher();
        ClearVioFrames();
        _cameraHands.Reset(keepConnection: CameraControllersAllowed);
        ChangeVioState("idle");

        // The rotary tracker starts at its regular eye origin when real positional tracking is switched off.
        if (_config.SourceMode == CaptureSourceMode.SteamVR)
        {
            var pose = _spatialHead.HasReference ? _spatialHead.Hold().Head :
                new HeadPoseOutput { Rotation = Quaternion.Identity };
            pose.Position = new Vector3(0f, 1.65f, 0f);
            if (_lastBrowserGyro is { } gyro && TrackingNowMs - _lastBrowserGyroMs <= 180) pose = gyro;
            PublishHead(new SpatialHeadSample(pose, pose, Vector3.Zero), ageMicros: null);
        }
        _spatialHead.Reset();
    }

    private void HandleVioPacket(ReadOnlySpan<byte> packet, double now)
    {
        if (packet[0] == 0x14)
        {
            if (!CameraControllersAllowed || !_vioHandClient.HasValue ||
                !VioCaptureTimeline.TryReadFrame(packet, out double captureMs) || captureMs <= _lastVioFrameStamp) return;
            if (packet[1] == 0 && _vioTimeline.TryGet(captureMs, now, out var frame))
                OfferVioFrame(frame.CaptureMs, frame.LocalCaptureMs, packet.ToArray());
            else if (_clients.TryGetValue(_vioHandClient.Value, out var subscriber) && subscriber.DetectionFrames)
            {
                // Android can still be tracking when Windows has expired or rejected that exact pose.
                var searchImage = packet.ToArray();
                searchImage[1] = 1;
                OfferVioFrame(captureMs, now, searchImage);
            }
            else if (packet[1] == 0 && (_pendingVioFrame is not { } queued || captureMs >= queued.CaptureMs))
                _pendingVioFrame = (captureMs, packet.ToArray());
            return;
        }

        if (packet[0] != 0x12 || packet.Length != SpatialCameraSample.PacketSize) return;
        if (packet[1] is 0 or 2)
        {
            LoseVioPosition(packet[1] == 0 ? "lost" : "initializing", now);
            return;
        }
        if (!SpatialCameraSample.TryRead(packet, out var observed) || observed.AgeMicros > 250_000) return;
        if (packet[1] == 3)
        {
            if (!_spatialHead.RotateWithoutPosition(observed, out var rotating)) return;
            LoseVioPosition("lost", now, publishFallback: false);
            _lastNativeRotationMs = now;
            PublishHead(rotating, ageMicros: null);
            return;
        }

        if (!_spatialHead.Observe(observed, now, out var view)) return;
        var framePose = new VioCapturePose(observed.CaptureMs, now - observed.AgeMicros / 1000.0, view.Camera);
        _vioTimeline.Add(framePose);
        PublishHead(view, observed.AgeMicros);
        ChangeVioState("tracking");
        if (_pendingVioFrame is { } pending && pending.CaptureMs <= observed.CaptureMs)
        {
            _pendingVioFrame = null;
            if (_vioTimeline.TryGet(pending.CaptureMs, now, out var match))
                OfferVioFrame(match.CaptureMs, match.LocalCaptureMs, pending.Packet);
        }
    }

    private async Task WatchVioAsync(Guid id, CancellationToken token)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
        int ticks = 0;
        try
        {
            while (await timer.WaitForNextTickAsync(token))
            {
                lock (_trackingLock)
                {
                    if (_vioClient != id) return;
                    var now = TrackingNowMs;
                    if (_vioState == "tracking" && !_spatialHead.HasPosition(now))
                        LoseVioPosition("lost", now);
                    if (++ticks % 20 == 0)
                        foreach (var session in _clients.Values) QueueVioStatus(session);
                }
            }
        }
        catch (OperationCanceledException) { }
    }

    private void LoseVioPosition(string state, double now, bool publishFallback = true)
    {
        if (_vioState == state) return;
        if (state == "initializing") _spatialHead.BeginSource();
        else _spatialHead.LosePosition();
        ClearVioFrames();
        _cameraHands.Reset(keepConnection: CameraControllersAllowed);
        ChangeVioState(state);
        if (publishFallback && _spatialHead.HasReference && _config.SourceMode == CaptureSourceMode.SteamVR)
        {
            var fallback = _lastBrowserGyro is { } gyro && now - _lastBrowserGyroMs <= 180
                ? _spatialHead.Fallback(gyro) : _spatialHead.Hold();
            PublishHead(fallback, ageMicros: null);
        }
    }

    private void ConfigureVioHands(ClientSession session, bool enabled)
    {
        if (enabled)
        {
            if (!_vioHandClient.HasValue && CameraControllersAllowed && IsVioViewer(session))
                _vioHandClient = session.Id;
        }
        else if (_vioHandClient == session.Id)
        {
            _vioHandClient = null;
            _pendingVioFrame = null;
            Interlocked.Exchange(ref session.PendingVioFrame, null);
            _cameraHands.Reset(keepConnection: CameraControllersAllowed);
        }
    }

    private void ReceiveVioHands(ReadOnlySpan<byte> packet)
    {
        if (packet.Length != CameraHandTracking.PacketSize) return;
        if (packet[1] == 3)
        {
            _cameraHands.Reset(keepConnection: CameraControllersAllowed);
            return;
        }
        var now = TrackingNowMs;
        if (_vioState == "tracking" && _spatialHead.HasPosition(now))
            _cameraHands.ReceiveVio(packet, _vioTimeline, now);
    }

    private void OfferVioFrame(double stamp, double localTime, byte[] packet)
    {
        if (_vioHandClient is not Guid id || !_clients.TryGetValue(id, out var session) ||
            !CameraControllersAllowed || !IsVioViewer(session)) return;
        var interval = stamp - _lastVioFrameStamp;
        if (interval <= 0) return;
        if (interval is >= 5 and <= 1000)
        {
            var rate = 1000 / interval;
            _vioCameraFps = _vioCameraFps > 0 ? .8 * _vioCameraFps + .2 * rate : rate;
        }
        _lastVioFrameStamp = stamp;
        _lastVioFrameTime = localTime;
        Interlocked.Exchange(ref session.PendingVioFrame, packet);
        session.WakeSender();
    }

    private void ClearVioFrames()
    {
        _vioTimeline.Clear();
        _pendingVioFrame = null;
        _lastVioFrameStamp = _lastVioFrameTime = double.NegativeInfinity;
        _vioCameraFps = 0;
        foreach (var session in _clients.Values) Interlocked.Exchange(ref session.PendingVioFrame, null);
    }

    private void ChangeVioState(string state)
    {
        if (_vioState == state) return;
        _vioState = state;
        foreach (var session in _clients.Values) QueueVioStatus(session);
    }

    private void QueueVioStatus(ClientSession session)
    {
        var age = TrackingNowMs - _lastVioFrameTime;
        var status = JsonSerializer.SerializeToUtf8Bytes(new
        {
            type = "vio",
            enabled = VioAvailable,
            state = VioAvailable ? _vioState : "idle",
            transport = VioAvailable && _vioClient.HasValue ? (_vioUsesUsb ? "usb" : "wifi") : null,
            hands = CameraControllersAllowed && IsVioViewer(session),
            cameraFps = age <= 1000 && _vioCameraFps > 0 ? Math.Round(_vioCameraFps, 1) : (double?)null,
            frameAgeMs = age is >= 0 and <= 1000 ? Math.Round(age) : (double?)null
        });
        Interlocked.Exchange(ref session.PendingVioStatus, status);
        session.WakeSender();
    }
}
