using System;
using System.IO;
using System.Net;
using System.Net.WebSockets;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using AuraVR.Server.Core;
using Microsoft.AspNetCore.Hosting;
using Xunit;

namespace AuraVR.Tests;

public class VideoCodecTests
{
    [Fact]
    public void LegacyAndNewSettingsRoundTrip()
    {
        Assert.Equal(VideoCodec.H264, JsonSerializer.Deserialize<AppConfig>("{}")!.Codec);
        Assert.Equal(VideoCodec.H264, JsonSerializer.Deserialize<AppConfig>("""{"UseH264":true}""")!.Codec);
        Assert.Equal(VideoCodec.Jpeg, JsonSerializer.Deserialize<AppConfig>("""{"UseH264":false}""")!.Codec);
        foreach (var codec in Enum.GetValues<VideoCodec>())
        {
            var json = JsonSerializer.Serialize(new AppConfig { Codec = codec });
            Assert.DoesNotContain("UseH264", json);
            Assert.Equal(codec, JsonSerializer.Deserialize<AppConfig>(json)!.Codec);
        }
    }

    [Fact]
    public void SharedStreamHonorsEveryViewerAndLegacyCaps()
    {
        static ViewerCodecs Caps(string json) => VideoCodecs.Parse(JsonSerializer.Deserialize<JsonElement>(json));
        var both = Caps("""{"webcodecs":true,"codecs":[4,5,3,99,null]}""");
        var hevc = Caps("""{"webcodecs":true,"codecs":[4]}""");
        var legacy = Caps("""{"webcodecs":true}""");
        var jpeg = Caps("""{"webcodecs":false,"codecs":[5]}""");
        Assert.Equal(VideoCodec.Av1, VideoCodecs.Select(VideoCodec.Av1, [both]));
        Assert.Equal(VideoCodec.Hevc, VideoCodecs.Select(VideoCodec.Hevc, [both, hevc]));
        Assert.Equal(VideoCodec.H264, VideoCodecs.Select(VideoCodec.Av1, [both, hevc]));
        Assert.Equal(VideoCodec.H264, VideoCodecs.Select(VideoCodec.Hevc, [both, legacy]));
        Assert.Equal(VideoCodec.Jpeg, VideoCodecs.Select(VideoCodec.Hevc, [both, jpeg]));
        Assert.Equal(VideoCodec.Jpeg, VideoCodecs.Select(VideoCodec.Jpeg, [both]));
    }
}

// Serialize desktop tests with the existing suite: they share a single native engine.
public partial class AuraVRTests
{
    [Theory]
    [InlineData(VideoCodec.Hevc)]
    [InlineData(VideoCodec.Av1)]
    public async Task ViewerCanChangeDecoderDuringCapture(VideoCodec preferred)
    {
        var cfg = new AppConfig { SourceMode = CaptureSourceMode.Desktop, TargetWidth = 1280,
            TargetHeight = 720, TargetFps = 60, BitrateMbps = 45, StreamAudio = false, Codec = preferred };
        using var server = new WebStreamingServer(cfg);
        await server.StartAsync((host, _) => host.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 18082)));
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var ct = timeout.Token;
            using var ws = new ClientWebSocket();
            await ws.ConnectAsync(new Uri("ws://127.0.0.1:18082/ws"), ct);
            var buf = new byte[65536];

            async Task<byte[]> NextPacket()
            {
                using var data = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await ws.ReceiveAsync(new ArraySegment<byte>(buf), ct);
                    Assert.NotEqual(WebSocketMessageType.Close, result.MessageType);
                    data.Write(buf, 0, result.Count);
                } while (!result.EndOfMessage);
                return data.ToArray();
            }

            async Task Caps(bool enabled, int[] codecs)
            {
                var bytes = JsonSerializer.SerializeToUtf8Bytes(new { type = "caps", webcodecs = enabled, codecs });
                await ws.SendAsync(bytes, WebSocketMessageType.Text, true, ct);
            }

            using var lens = JsonDocument.Parse(await NextPacket());
            Assert.Equal((int)preferred, lens.RootElement.GetProperty("preferredCodec").GetInt32());
            await Caps(true, [(int)preferred]);
            // Strict mode requires both encoders on the test machine. Other PCs may fall back.
            bool strict = Environment.GetEnvironmentVariable("AURAVR_TEST_CODECS") == "1";
            bool gotKey = false;
            for (int i = 0; i < 90; ++i)
            {
                var frame = await NextPacket();
                if (frame[0] != (byte)preferred) continue;
                Assert.Equal(1280, BitConverter.ToUInt16(frame, 2));
                if (!gotKey)
                {
                    Assert.Equal(1, frame[1]);
                    if (preferred == VideoCodec.Av1) Assert.NotEqual((byte)'D', frame[10]);
                    else Assert.Equal(0, frame[10]);
                    gotKey = true;
                }
                else break;
            }
            Assert.True(gotKey || !strict, $"No {preferred} keyframe from Windows");
            await Caps(true, []);
            byte[] packet;
            do { packet = await NextPacket(); } while (packet[0] != 1 && packet[0] != 2);
            if (strict) Assert.Equal(1, packet[0]);
            if (gotKey) Assert.Equal(1, packet[1]);
            await Caps(false, []);
            do { packet = await NextPacket(); } while (packet[0] != 2);
            Assert.Equal(0xff, packet[10]);
            Assert.Equal(0xd8, packet[11]);
            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Done", ct);
        }
        finally { await server.StopAsync(); }
    }
}
