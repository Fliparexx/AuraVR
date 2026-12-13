using System;
using System.Buffers.Binary;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net.Http;
using System.Net.Security;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media.Imaging;
using AuraVR.Server.Core;
using Microsoft.AspNetCore.Hosting;
using Xunit;

namespace AuraVR.Tests;

public partial class AuraVRTests
{
    [Fact]
    public async Task WebcamMotionDoesNotMovePhonePalmsAndOnlyFreeWristsReachTheDriver()
    {
        var config = new AppConfig { SourceMode = CaptureSourceMode.SteamVR, StreamAudio = false,
            AllowCameraControllers = true, HttpPort = 18089, HttpsPort = 18449, NeckModelEnabled = false };
        using var server = new WebStreamingServer(config);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        await server.StartAsync();
        try
        {
            using var ws = new ClientWebSocket();
            await ws.ConnectAsync(new Uri("ws://127.0.0.1:18089/ws"), timeout.Token);
            using var memory = System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting(@"Local\AuraVR_CameraHands_v1");
            using var hands = memory.CreateViewAccessor();
            var gyro = new byte[20];
            gyro[0] = 0x10;
            BitConverter.TryWriteBytes(gyro.AsSpan(16), 1f);
            var packet = new byte[CameraHandTracking.PacketSize];
            packet[0] = 0x11;
            packet[1] = 1;
            var skeleton = LimbTrackingTests.Standing();
            var reference = new TorsoFrame(0, 0, .25f);
            Assert.True(server.StartBody(reference, 2, .5f));
            double capture = 1000;
            async Task Send(int mask, bool phoneOnly = false, bool publishBody = true)
            {
                var left = new NativeHandState { Flags = (mask & 1) != 0 ? 3u : 0u, Qw = 1, X = -.18f, Z = -.62f };
                var right = new NativeHandState { Flags = (mask & 2) != 0 ? 5u : 0u, Qw = 1, X = .22f, Z = -.54f };
                MemoryMarshal.Write(packet.AsSpan(4), in left);
                MemoryMarshal.Write(packet.AsSpan(44), in right);
                BitConverter.TryWriteBytes(packet.AsSpan(84), capture += 40);
                var sequence = hands.ReadInt64(0);
                await ws.SendAsync(gyro, WebSocketMessageType.Binary, true, timeout.Token);
                await ws.SendAsync(packet, WebSocketMessageType.Binary, true, timeout.Token);
                while (hands.ReadInt64(0) == sequence || (hands.ReadInt64(0) & 1) != 0)
                    await Task.Delay(2, timeout.Token);
                if (publishBody)
                    server.ObserveBody(reference with { Scale = capture < 1450 ? .3f : .22f }, 0, skeleton, phoneOnly);
                await Task.Delay(10, timeout.Token);
            }

            for (int i = 0; i < 6; i++) await Send(1);
            using var bodyMap = System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting(BodyPublisher.MapName);
            using var body = bodyMap.CreateViewAccessor();
            Assert.Equal(0, body.ReadInt32(24));
            Assert.Equal(1, body.ReadInt32(56));
            Assert.Contains("Izq. móvil · Der. PC", server.BodyStatus);
            for (int i = 0; i < 22; i++)
            {
                await Send(3);
                Assert.Equal(CameraHandTracking.HeadRelative | 3u, hands.ReadUInt32(20));
                Assert.Equal(CameraHandTracking.HeadRelative | 5u, hands.ReadUInt32(60));
                Assert.Equal(-.62f, hands.ReadSingle(32), 5);
                Assert.Equal(-.54f, hands.ReadSingle(72), 5);
                Assert.Equal(0, body.ReadInt32(24));
                Assert.Equal(0, body.ReadInt32(56));
            }
            await Send(2);
            Assert.Equal(CameraHandTracking.HeadRelative | 1u, hands.ReadUInt32(20));
            Assert.Equal(0, body.ReadInt32(24));
            for (int i = 0; i < 12; i++) await Send(2);
            Assert.Equal(1, body.ReadInt32(24));
            Assert.Equal(0, body.ReadInt32(56));
            Assert.Contains("Izq. PC · Der. móvil", server.BodyStatus);
            await Send(2, phoneOnly: true);
            Assert.Equal(0, body.ReadInt32(24));
            for (int slot = 2; slot < LimbTracking.Count; slot++)
                Assert.Equal(1, body.ReadInt32(24 + slot * 32));
            await Send(3);
            Assert.Equal(-.62f, hands.ReadSingle(32), 5);
            server.StopBody();
            await Send(3, publishBody: false);
            Assert.Equal(3u, hands.ReadUInt32(20));
            Assert.Equal(1.65f, hands.ReadSingle(28), 5);
        }
        finally { await server.StopAsync(); }
    }

    [Fact]
    public async Task WebcamDisplacementReachesNativePoseAndReleasesOnStop()
    {
        var config = new AppConfig { SourceMode = CaptureSourceMode.SteamVR, StreamAudio = false,
            HttpPort = 18087, HttpsPort = 18447, NeckModelEnabled = false };
        using var server = new WebStreamingServer(config);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        await server.StartAsync();
        try
        {
            using var ws = new ClientWebSocket();
            await ws.ConnectAsync(new Uri("ws://127.0.0.1:18087/ws"), timeout.Token);
            using var memory = System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting(@"Local\AuraVR_Control_v2");
            using var pose = memory.CreateViewAccessor();
            var gyro = new byte[20];
            gyro[0] = 0x10;
            BitConverter.TryWriteBytes(gyro.AsSpan(16), 1f);
            Assert.True(server.StartBody(new TorsoFrame(0, 0, .25f), 2, .5f));
            var skeleton = LimbTrackingTests.Standing();
            for (int i = 0; i < 45; i++)
            {
                server.ObserveBody(new TorsoFrame(.1f, -.1f, .3f), 0, skeleton);
                await ws.SendAsync(gyro, WebSocketMessageType.Binary, true, timeout.Token);
                await Task.Delay(20, timeout.Token);
            }
            // XYZ doubles in AuraVRControlShm v2, shared with the SteamVR driver.
            Assert.InRange(pose.ReadDouble(72), .14, .19);
            Assert.InRange(pose.ReadDouble(80), 1.46, 1.51);
            Assert.InRange(pose.ReadDouble(88), -.36, -.30);
            using var bodyMap = System.IO.MemoryMappedFiles.MemoryMappedFile.OpenExisting(BodyPublisher.MapName);
            using var body = bodyMap.CreateViewAccessor();
            Assert.Equal(1, body.ReadInt32(16));
            for (int slot = 0; slot < LimbTracking.Count; slot++)
                Assert.Equal(1, body.ReadInt32(24 + slot * 32));
            Assert.InRange(body.ReadSingle(28), -.04f, .01f);
            Assert.InRange(body.ReadSingle(36), -.36f, -.30f);
            server.StopBody();
            Assert.Equal(0, body.ReadInt32(16));
            await ws.SendAsync(gyro, WebSocketMessageType.Binary, true, timeout.Token);
            while (pose.ReadDouble(72) != 0) await Task.Delay(10, timeout.Token);
            Assert.True(config.EnableSpatialTracking);
        }
        finally { await server.StopAsync(); }
    }

    [Fact]
    public void HeadTrackingProcessor_AutoCentersAndRecentersYaw()
    {
        var proc = new HeadTrackingProcessor();
        // Rotate 90 degrees left around Y
        var qInit = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI / 2f);
        var p1 = proc.Update(qInit, smoothing: 0f, neckModel: false);

        // First sample should auto-center Yaw near 0
        Assert.InRange(p1.YawDeg, -1.0f, 1.0f);
        Assert.InRange(p1.PitchDeg, -1.0f, 1.0f);

        // Turn 30 degrees right (-30 deg around Y)
        var qTurn = Quaternion.CreateFromAxisAngle(Vector3.UnitY, (MathF.PI / 2f) - (MathF.PI / 6f));
        var p2 = proc.Update(qTurn, smoothing: 0f, neckModel: false);
        Assert.InRange(p2.YawDeg, -31.0f, -29.0f);

        // Recenter now -> Yaw returns near 0
        proc.Recenter();
        var p3 = proc.Update(qTurn, smoothing: 0f, neckModel: false);
        Assert.InRange(p3.YawDeg, -1.0f, 1.0f);
    }

    [Fact]
    public void HeadTrackingProcessor_NeckModelOffsetsPositionWhenTilting()
    {
        var proc = new HeadTrackingProcessor();
        proc.Update(Quaternion.Identity, smoothing: 0f, neckModel: true);
        var pitchUp = Quaternion.CreateFromAxisAngle(Vector3.UnitX, MathF.PI / 4f);
        var p = proc.Update(pitchUp, smoothing: 0f, neckModel: true);

        Assert.True(p.Position.Z > 0.01f || p.Position.Y < 1.65f);
    }

    [Fact]
    public void HeadTrackingProcessor_UsesSensorTimingAndShortestRotation()
    {
        var processor = new HeadTrackingProcessor();
        processor.Update(Quaternion.Identity, 0, false, sensorTimeMs: 0);
        processor.Update(Quaternion.CreateFromAxisAngle(Vector3.UnitY, 179 * MathF.PI / 180), 0, false, sensorTimeMs: 100);
        var crossing = processor.Update(Quaternion.CreateFromAxisAngle(Vector3.UnitY, -179 * MathF.PI / 180), 0, false, sensorTimeMs: 110);
        Assert.InRange(crossing.AngularVelocity.Y, 3.48f, 3.51f);
        Assert.InRange(crossing.DeltaYawDeg, 1.99f, 2.01f);

        var paused = processor.Update(Quaternion.Identity, 0, false, sensorTimeMs: 900);
        Assert.Equal(Vector3.Zero, paused.AngularVelocity);
        var tilted = processor.Update(Quaternion.CreateFromAxisAngle(Vector3.UnitZ, 0.04f), 0, false, sensorTimeMs: 910);
        Assert.InRange(tilted.AngularVelocity.Z, 3.99f, 4.01f);
    }

    [Fact]
    public void AppConfig_DefaultIs2K_Above1080pLimit()
    {
        var cfg = new AppConfig();
        Assert.Equal(2560, cfg.TargetWidth);
        Assert.Equal(1440, cfg.TargetHeight);
        Assert.True(cfg.TargetWidth > 1920 && cfg.TargetHeight > 1080);
        Assert.Contains(AppConfig.ResolutionPresets, r => r.Width == 2560 && r.Height == 1440);
        Assert.Contains(AppConfig.ResolutionPresets, r => r.Width == 2880 && r.Height == 1440);
        Assert.Contains(AppConfig.ResolutionPresets, r => r.Width == 3840 && r.Height == 2160);
    }

    [Fact]
    public void NativeDriverDll_ExportsHmdDriverFactory()
    {
        var dllPath = Path.GetFullPath(Path.Combine(
            AppContext.BaseDirectory, "..", "..", "..", "..", "..",
            "driver_package", "auravr", "bin", "win64", "driver_auravr.dll"));
        Assert.True(File.Exists(dllPath), $"Missing driver DLL at {dllPath}");

        IntPtr lib = NativeLibrary.Load(dllPath);
        try
        {
            Assert.True(NativeLibrary.TryGetExport(lib, "HmdDriverFactory", out IntPtr factoryPtr));
            Assert.NotEqual(IntPtr.Zero, factoryPtr);
        }
        finally
        {
            NativeLibrary.Free(lib);
        }
    }

    [Fact]
    public async Task VioLoopbackLeaseRelaysOnlyFramesWithTheirMatchingTrackedPose()
    {
        var cfg = new AppConfig
        {
            SourceMode = CaptureSourceMode.SteamVR, StreamAudio = false,
            AllowCameraControllers = true, HttpPort = 18081, HttpsPort = 18444
        };
        using var server = new WebStreamingServer(cfg);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(8));
        await server.StartAsync();
        var token = timeout.Token;
        try
        {
            var origin = $"ws://127.0.0.1:{cfg.HttpPort}";
            using var viewer = new ClientWebSocket();
            await viewer.ConnectAsync(new Uri(origin + "/ws"), token);
            using var browserPublisher = new ClientWebSocket();
            browserPublisher.Options.SetRequestHeader("Origin", $"http://127.0.0.1:{cfg.HttpPort}");
            await Assert.ThrowsAsync<WebSocketException>(() => browserPublisher.ConnectAsync(new Uri(origin + "/vio"), token));
            using var producer = new ClientWebSocket();
            await producer.ConnectAsync(new Uri(origin + "/vio"), token);
            using var conflictingProducer = new ClientWebSocket();
            await Assert.ThrowsAsync<WebSocketException>(() => conflictingProducer.ConnectAsync(new Uri(origin + "/vio"), token));

            await SendText("""{"type":"vio-hands","enabled":true}""");
            await SendText("""{"type":"ping","t":100}""");
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"pong\""));

            const double captureStamp = 83_903_362.987;
            var frame = new byte[24];
            frame[0] = 0x14;
            frame[20] = frame[22] = 0xff;
            frame[21] = 0xd8;
            frame[23] = 0xd9;
            BinaryPrimitives.WriteDoubleLittleEndian(frame.AsSpan(8), captureStamp);
            BinaryPrimitives.WriteSingleLittleEndian(frame.AsSpan(16), .8f);
            var invalid = (byte[])frame.Clone();
            BinaryPrimitives.WriteDoubleLittleEndian(invalid.AsSpan(8), captureStamp - 1);
            await producer.SendAsync(invalid, WebSocketMessageType.Binary, true, token);

            var pose = new byte[SpatialCameraSample.PacketSize];
            pose[0] = 0x12;
            pose[1] = 1;
            BinaryPrimitives.WriteDoubleLittleEndian(pose.AsSpan(8), captureStamp);
            BinaryPrimitives.WriteSingleLittleEndian(pose.AsSpan(40), 1f);
            BinaryPrimitives.WriteSingleLittleEndian(pose.AsSpan(68), 1f);
            await producer.SendAsync(pose, WebSocketMessageType.Binary, true, token);
            await producer.SendAsync(frame, WebSocketMessageType.Binary, true, token);
            var relayed = await ReadUntil((type, bytes) => type == WebSocketMessageType.Binary && bytes.Length > 0 && bytes[0] == 0x14);
            Assert.Equal(frame, relayed);

            pose[1] = 0;
            await producer.SendAsync(pose, WebSocketMessageType.Binary, true, token);
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"state\":\"lost\""));
            await SendText("""{"type":"vio-hands","enabled":true,"detectionFrames":true}""");
            await SendText("""{"type":"ping","t":101}""");
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"t\":101"));
            frame[1] = 1;
            BinaryPrimitives.WriteDoubleLittleEndian(frame.AsSpan(8), captureStamp + 67);
            await producer.SendAsync(frame, WebSocketMessageType.Binary, true, token);
            Assert.Equal(frame, await ReadUntil((type, bytes) => type == WebSocketMessageType.Binary &&
                bytes.Length > 1 && bytes[0] == 0x14 && bytes[1] == 1));
            await producer.CloseAsync(WebSocketCloseStatus.NormalClosure, null, token);
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"state\":\"idle\""));

            using var activeVio = new ClientWebSocket();
            await activeVio.ConnectAsync(new Uri(origin + "/vio"), token);
            pose[1] = 1;
            await activeVio.SendAsync(pose, WebSocketMessageType.Binary, true, token);
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"state\":\"tracking\""));

            string viewerUrl = "https://192.0.2.24:18444/";
            string pairedUrl = server.BuildViewerPairingUrl(viewerUrl);
            Assert.Contains("#vio=", pairedUrl);
            cfg.EnableSpatialTracking = false;
            server.NotifyConfigChanged();
            Assert.Equal(pairedUrl, server.BuildViewerPairingUrl(viewerUrl));

            var closed = await activeVio.ReceiveAsync(new ArraySegment<byte>(new byte[128]), token);
            Assert.Equal(WebSocketMessageType.Close, closed.MessageType);
            Assert.Equal(WebSocketCloseStatus.PolicyViolation, closed.CloseStatus);
            Assert.Equal("6DoF desactivado en Windows", closed.CloseStatusDescription);
            await activeVio.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, null, token);
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"type\":\"vio\",\"enabled\":false,\"state\":\"idle\""));
            using var blockedVio = new ClientWebSocket();
            blockedVio.Options.CollectHttpResponseDetails = true;
            await Assert.ThrowsAsync<WebSocketException>(() => blockedVio.ConnectAsync(new Uri(origin + "/vio"), token));
            Assert.Equal(System.Net.HttpStatusCode.Locked, blockedVio.HttpStatusCode);

            cfg.EnableSpatialTracking = true;
            server.NotifyConfigChanged();
            using var reenabledVio = new ClientWebSocket();
            await reenabledVio.ConnectAsync(new Uri(origin + "/vio"), token);
            await SendText("""{"type":"ping","t":200}""");
            await ReadUntil((type, bytes) => type == WebSocketMessageType.Text &&
                Encoding.UTF8.GetString(bytes).Contains("\"type\":\"pong\",\"t\":200"));
            await reenabledVio.CloseAsync(WebSocketCloseStatus.NormalClosure, null, token);

            Task SendText(string json) => viewer.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(json)),
                WebSocketMessageType.Text, true, token);

            async Task<byte[]> ReadUntil(Func<WebSocketMessageType, byte[], bool> match)
            {
                var buffer = new byte[8192];
                while (true)
                {
                    using var stream = new MemoryStream();
                    WebSocketReceiveResult part;
                    do
                    {
                        part = await viewer.ReceiveAsync(new ArraySegment<byte>(buffer), token);
                        Assert.NotEqual(WebSocketMessageType.Close, part.MessageType);
                        stream.Write(buffer, 0, part.Count);
                    } while (!part.EndOfMessage);
                    var bytes = stream.ToArray();
                    if (match(part.MessageType, bytes)) return bytes;
                }
            }
        }
        finally { await server.StopAsync(); }
    }

    [Fact]
    public void CachedCertificateRepairsStaleDownloadWithoutChangingThePin()
    {
        var folder = Directory.CreateTempSubdirectory("auravr-cert-");
        try
        {
            var ips = new[] { "192.0.2.50" };
            var download = Path.Combine(folder.FullName, "auravr_tls.cer");
            using var first = NetworkHelper.GetOrCreateTlsCertificate(ips, folder.FullName);
            File.WriteAllBytes(download, new byte[] { 0, 1, 2 });
            using var reused = NetworkHelper.GetOrCreateTlsCertificate(ips, folder.FullName);
            Assert.Equal(first.RawData, reused.RawData);
            Assert.Equal(reused.RawData, File.ReadAllBytes(download));
            Assert.True(reused.MatchesHostname(ips[0]));
            using var changed = NetworkHelper.GetOrCreateTlsCertificate(new[] { "192.0.2.51" }, folder.FullName);
            Assert.False(MatchesQrPin(changed, first.GetCertHashString(HashAlgorithmName.SHA256)));
            Assert.Equal(changed.RawData, File.ReadAllBytes(download));
        }
        finally { folder.Delete(recursive: true); }
    }

    private static bool MatchesQrPin(X509Certificate? certificate, string pin) =>
        certificate is X509Certificate2 leaf && leaf.NotBefore <= DateTime.Now && leaf.NotAfter > DateTime.Now &&
        string.Equals(pin, leaf.GetCertHashString(HashAlgorithmName.SHA256), StringComparison.OrdinalIgnoreCase);

    private static SocketsHttpHandler QrTransport(string pin, string? pipeName)
    {
        var handler = new SocketsHttpHandler
        {
            UseProxy = false,
            AllowAutoRedirect = false,
            SslOptions = new SslClientAuthenticationOptions
            {
                // A self-signed leaf is expected. Require the exact QR pin, validity and hostname.
                RemoteCertificateValidationCallback = (_, cert, _, errors) =>
                    (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) == 0 && MatchesQrPin(cert, pin)
            }
        };
        if (pipeName == null) return handler;

        // Carry actual HTTPS and WSS over a private local pipe. System HTTPS inspection
        // can substitute a different certificate on TCP, even on the loopback interface.
        handler.ConnectCallback = async (_, token) =>
        {
            var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
            try
            {
                await pipe.ConnectAsync(token);
                return pipe;
            }
            catch { pipe.Dispose(); throw; }
        };
        return handler;
    }

    [Fact]
    public async Task AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket()
    {
        var cfg = new AppConfig { SourceMode = CaptureSourceMode.Desktop, TargetWidth = 1280,
            TargetHeight = 720, TargetFps = 30, StreamAudio = false, HttpPort = 18083, HttpsPort = 18446 };
        using var server = new WebStreamingServer(cfg);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        // Opt into testing this machine's actual LAN path with AURAVR_TEST_QR_LAN=1.
        var pipeName = Environment.GetEnvironmentVariable("AURAVR_TEST_QR_LAN") == "1"
            ? null : $"auravr-qr-{Guid.NewGuid():N}";
        var folder = pipeName == null ? null : Directory.CreateTempSubdirectory("auravr-qr-");
        try
        {
            if (pipeName == null) await server.StartAsync();
            else await server.StartAsync((host, useTls) => host.UseNamedPipes(config => config.CurrentUserOnly = true)
                .ConfigureKestrel(k => k.ListenNamedPipe(pipeName, useTls)), folder!.FullName);
            var host = NetworkHelper.GetLocalNetworkOptions().Select(item => item.Ip)
                .FirstOrDefault(ip => !System.Net.IPAddress.IsLoopback(System.Net.IPAddress.Parse(ip)));
            var advertised = $"https://{host ?? "192.0.2.50"}:{cfg.HttpsPort}";
            var qr = new Uri(server.BuildViewerPairingUrl(advertised, androidApp: true));
            Assert.Equal("auravr", qr.Scheme);
            Assert.Equal("connect", qr.Host);
            var fields = System.Web.HttpUtility.ParseQueryString(qr.Query);
            Assert.Equal(advertised, fields["server"]);
            var key = fields["key"]!;
            var pin = fields["pin"]!;
            Assert.Equal($"#vio={key}.{pin}", new Uri(server.BuildViewerPairingUrl(advertised)).Fragment);
            var origin = host == null ? $"https://127.0.0.1:{cfg.HttpsPort}" : fields["server"]!;
            using var client = new HttpClient(QrTransport(pin, pipeName));
            using var download = await client.GetAsync(origin + "/cert/auravr.cer", timeout.Token);
            download.EnsureSuccessStatusCode();
            Assert.True(download.Headers.CacheControl?.NoStore);
            var der = await download.Content.ReadAsByteArrayAsync(timeout.Token);
            Assert.Equal(pin, Convert.ToHexStringLower(SHA256.HashData(der)));
            using var leaf = X509CertificateLoader.LoadCertificate(der);
            Assert.True(leaf.MatchesHostname(new Uri(origin).Host));
            Assert.False(leaf.HasPrivateKey);
            using var wrongPin = new HttpClient(QrTransport(new string('0', 64), pipeName));
            var rejected = await Assert.ThrowsAsync<HttpRequestException>(() =>
                wrongPin.GetAsync(origin + "/api/info", timeout.Token));
            Assert.Equal(HttpRequestError.SecureConnectionError, rejected.HttpRequestError);
            client.DefaultRequestHeaders.Authorization = new("Bearer", new string('0', 64));
            using var stale = await client.GetAsync(origin + "/api/info", timeout.Token);
            Assert.Equal(System.Net.HttpStatusCode.Forbidden, stale.StatusCode);
            client.DefaultRequestHeaders.Authorization = new("Bearer", key);
            Assert.Contains("\"width\":1280", await client.GetStringAsync(origin + "/api/info", timeout.Token));
            using var socket = new ClientWebSocket();
            using var transport = new HttpMessageInvoker(QrTransport(pin, pipeName));
            await socket.ConnectAsync(new UriBuilder(origin) { Scheme = "wss", Path = "/ws" }.Uri, transport, timeout.Token);
            var caps = JsonSerializer.SerializeToUtf8Bytes(new { type = "caps", webcodecs = true, vioKey = key });
            await socket.SendAsync(caps, WebSocketMessageType.Text, true, timeout.Token);
            await socket.SendAsync(Encoding.UTF8.GetBytes("""{"type":"ping","t":71}"""), WebSocketMessageType.Text, true, timeout.Token);
            var buffer = new byte[64 * 1024];
            while (true)
            {
                var msg = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), timeout.Token);
                Assert.NotEqual(WebSocketMessageType.Close, msg.MessageType);
                if (msg.MessageType == WebSocketMessageType.Text && msg.EndOfMessage &&
                    Encoding.UTF8.GetString(buffer, 0, msg.Count).Contains("\"pong\"")) break;
            }
        }
        finally
        {
            await server.StopAsync();
            folder?.Delete(recursive: true);
        }
    }

    [Theory]
    [InlineData(2560, 1440, true, 60)]
    [InlineData(2712, 1220, true, 60)]
    [InlineData(3840, 2160, false, 60)]
    [InlineData(3840, 2160, true, 60)]
    [InlineData(1280, 720, true, 165)]
    public async Task WebStreamingServer_EndToEnd_StreamsSelectedResolutionAndAppliesViewerSettings(int width, int height, bool h264, int fps)
    {
        var cfg = new AppConfig
        {
            SourceMode = CaptureSourceMode.Desktop,
            MonitorIndex = 0,
            SbsMode = Sbs3DMode.MonoDuplicate,
            TargetWidth = width,
            TargetHeight = height,
            TargetFps = fps,
            ViewerSharpness = 40,
            Codec = h264 ? VideoCodec.H264 : VideoCodec.Jpeg,
            BitrateMbps = 45,
            StreamAudio = false,
            HttpPort = 18080,
            HttpsPort = 18443
        };

        using var server = new WebStreamingServer(cfg);
        await server.StartAsync();

        try
        {
            // Verify HTTP static web client is served
            using var http = new HttpClient();
            var html = await http.GetStringAsync($"http://127.0.0.1:{cfg.HttpPort}/");
            Assert.Contains("AuraVR 2K", html);

            var infoJson = await http.GetStringAsync($"http://127.0.0.1:{cfg.HttpPort}/api/info");
            using var info = JsonDocument.Parse(infoJson);
            Assert.Equal(width, info.RootElement.GetProperty("width").GetInt32());
            Assert.Equal(fps, info.RootElement.GetProperty("fps").GetInt32());

            // The local certificate is self-signed. Allow it only for this integration probe.
            using var https = new HttpClient(new HttpClientHandler
            {
                ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator
            });
            Assert.Contains(width.ToString(), await https.GetStringAsync($"https://127.0.0.1:{cfg.HttpsPort}/api/info"));

            // Connect WebSocket client, send pose, receive lens JSON + real 2K video frame
            using var ws = new ClientWebSocket();
            await ws.ConnectAsync(new Uri($"ws://127.0.0.1:{cfg.HttpPort}/ws"), CancellationToken.None);

            // Send pose packet (0x10)
            var pose = new byte[fps == 165 ? 28 : 20];
            pose[0] = 0x10;
            BitConverter.TryWriteBytes(pose.AsSpan(16, 4), 1.0f); // qw = 1
            if (pose.Length == 28) BitConverter.TryWriteBytes(pose.AsSpan(20, 8), 120.5);
            await ws.SendAsync(pose, WebSocketMessageType.Binary, true, CancellationToken.None);

            // Send ping
            var pingBytes = Encoding.UTF8.GetBytes("{\"type\":\"ping\",\"t\":123.4}");
            await ws.SendAsync(pingBytes, WebSocketMessageType.Text, true, CancellationToken.None);

            bool gotLens = false;
            bool gotSharpnessUpdate = false;
            bool gotPong = false;
            bool gotVideo = false;
            var recvBuf = new byte[64 * 1024];

            using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            while (!(gotLens && gotSharpnessUpdate && gotPong && gotVideo))
            {
                using var message = new MemoryStream();
                WebSocketReceiveResult res;
                do
                {
                    res = await ws.ReceiveAsync(recvBuf, timeoutCts.Token);
                    message.Write(recvBuf, 0, res.Count);
                } while (!res.EndOfMessage);
                byte[] payload = message.ToArray();
                if (res.MessageType == WebSocketMessageType.Text)
                {
                    var txt = Encoding.UTF8.GetString(payload);
                    using var doc = JsonDocument.Parse(txt);
                    var t = doc.RootElement.GetProperty("type").GetString();
                    if (t == "lens")
                    {
                        Assert.Equal(fps, doc.RootElement.GetProperty("fps").GetInt32());
                        int sharpness = doc.RootElement.GetProperty("sharpness").GetInt32();
                        if (!gotLens)
                        {
                            Assert.Equal(40, sharpness);
                            gotLens = true;
                            cfg.ViewerSharpness = 65;
                            server.NotifyViewerSettingsChanged();
                        }
                        else
                        {
                            Assert.Equal(65, sharpness);
                            gotSharpnessUpdate = true;
                        }
                    }
                    if (t == "pong") gotPong = true;
                }
                else if (res.MessageType == WebSocketMessageType.Binary && payload.Length > 10)
                {
                    byte pktType = payload[0];
                    if (pktType == 1 || pktType == 2)
                    {
                        Assert.Equal(width, BitConverter.ToUInt16(payload, 2));
                        Assert.Equal(height, BitConverter.ToUInt16(payload, 4));
                        if (!h264) Assert.Equal(2, pktType);
                        if (pktType == 2)
                        {
                            using var jpeg = new MemoryStream(payload, 10, payload.Length - 10);
                            var decoded = new JpegBitmapDecoder(jpeg, BitmapCreateOptions.None, BitmapCacheOption.OnLoad).Frames[0];
                            Assert.Equal(width, decoded.PixelWidth);
                            Assert.Equal(height, decoded.PixelHeight);
                        }
                        gotVideo = true;
                    }
                }
            }

            Assert.True(gotLens, "Did not receive initial lens calibration JSON.");
            Assert.True(gotPong, "Did not receive pong response.");
            Assert.True(gotVideo, $"Did not receive {width}×{height} video frame.");

            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Test done", CancellationToken.None);
        }
        finally
        {
            await server.StopAsync();
        }
    }
}
