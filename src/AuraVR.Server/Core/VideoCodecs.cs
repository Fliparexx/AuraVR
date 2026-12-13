using System;
using System.Collections.Generic;
using System.Text.Json;

namespace AuraVR.Server.Core;

// First byte of the binary WebSocket packet. 3 remains reserved for PCM audio.
public enum VideoCodec : byte { H264 = 1, Jpeg = 2, Hevc = 4, Av1 = 5 }

[Flags]
internal enum ViewerCodecs { JpegOnly = 0, H264 = 1, Hevc = 2, Av1 = 4 }

internal static class VideoCodecs
{
    // Older viewers send only webcodecs=true. They cannot consume HEVC or AV1.
    public static ViewerCodecs Parse(JsonElement caps)
    {
        if (!caps.TryGetProperty("webcodecs", out var web) || web.ValueKind != JsonValueKind.True)
            return ViewerCodecs.JpegOnly;
        var result = ViewerCodecs.H264;
        if (caps.TryGetProperty("codecs", out var codecs) && codecs.ValueKind == JsonValueKind.Array)
            foreach (var item in codecs.EnumerateArray())
                if (item.ValueKind == JsonValueKind.Number && item.TryGetInt32(out int id))
                    result |= id switch { 4 => ViewerCodecs.Hevc, 5 => ViewerCodecs.Av1, _ => 0 };
        return result;
    }

    public static VideoCodec Select(VideoCodec preferred, IEnumerable<ViewerCodecs> viewers)
    {
        var common = ViewerCodecs.H264 | ViewerCodecs.Hevc | ViewerCodecs.Av1;
        foreach (var viewer in viewers) common &= viewer;
        if (preferred == VideoCodec.Jpeg || (common & ViewerCodecs.H264) == 0) return VideoCodec.Jpeg;
        if (preferred == VideoCodec.Hevc && (common & ViewerCodecs.Hevc) != 0) return VideoCodec.Hevc;
        if (preferred == VideoCodec.Av1 && (common & ViewerCodecs.Av1) != 0) return VideoCodec.Av1;
        return VideoCodec.H264;
    }

    public static string Name(VideoCodec codec) => codec switch
    {
        VideoCodec.Av1 => "AV1", VideoCodec.Hevc => "HEVC", VideoCodec.Jpeg => "JPEG", _ => "H.264"
    };
}
