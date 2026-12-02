using System;
using System.IO;
using System.Net.Http;
using System.Net.WebSockets;
using System.Numerics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media.Imaging;
using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class AuraVRTests
{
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
            UseH264 = h264,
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
