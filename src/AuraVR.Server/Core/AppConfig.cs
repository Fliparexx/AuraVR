using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;

namespace AuraVR.Server.Core;

public enum CaptureSourceMode
{
    SteamVR = 0,
    Desktop = 1,
    Window = 2
}

public enum Sbs3DMode
{
    PassThrough = 0,
    MonoDuplicate = 1,
    Fake3D = 2
}

public class ResolutionPreset
{
    public string Name { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public bool IsCustom { get; set; }
    public override string ToString() => UiText.T(Name);
}

public class LensProfile
{
    public string Name { get; set; } = "";
    public float K1 { get; set; }
    public float K2 { get; set; }
    public float Scale { get; set; }
    public float IpdMm { get; set; }
    public float VerticalOffset { get; set; }
    public float ChromaticAberration { get; set; }
    public float ScreenToLensMm { get; set; }
    public float TrayToLensMm { get; set; }
    public float FieldOfViewDegrees { get; set; }
    public override string ToString() => UiText.T(Name);
}

public class AppConfig
{
    public string? Language { get; set; }
    public const int MinTargetFps = 15;
    public const int MaxTargetFps = 165;
    public const int MaxBitrateMbps = 250;

    public static readonly List<ResolutionPreset> ResolutionPresets = new()
    {
        new ResolutionPreset { Name = "2560 × 1440 (2K QHD — Recomendado)", Width = 2560, Height = 1440 },
        new ResolutionPreset { Name = "2880 × 1440 (2K Panorámico 18:9)", Width = 2880, Height = 1440 },
        new ResolutionPreset { Name = "3200 × 1440 (2K+ UltraWide)", Width = 3200, Height = 1440 },
        new ResolutionPreset { Name = "3840 × 2160 (4K UHD)", Width = 3840, Height = 2160 },
        new ResolutionPreset { Name = "1920 × 1080 (Full HD)", Width = 1920, Height = 1080 },
        new ResolutionPreset { Name = "Personalizada", Width = 2560, Height = 1440, IsCustom = true },
        new ResolutionPreset { Name = "2712 × 1220 (POCO X6 Pro)", Width = 2712, Height = 1220 }
    };

    public static readonly List<LensProfile> LensProfiles = new()
    {
        new LensProfile { Name = "Google Cardboard v2", K1 = 0.34f, K2 = 0.14f, Scale = 1.00f, IpdMm = 63.0f, VerticalOffset = 0.0f, ChromaticAberration = 0.012f },
        new LensProfile { Name = "BOBOVR Z4 / Z6", K1 = 0.22f, K2 = 0.08f, Scale = 1.06f, IpdMm = 64.0f, VerticalOffset = 0.0f, ChromaticAberration = 0.008f },
        new LensProfile { Name = "VR Shinecon", K1 = 0.28f, K2 = 0.10f, Scale = 1.02f, IpdMm = 63.5f, VerticalOffset = 0.0f, ChromaticAberration = 0.010f },
        new LensProfile { Name = "Homido V2", K1 = 0.30f, K2 = 0.12f, Scale = 1.04f, IpdMm = 63.0f, VerticalOffset = 0.0f, ChromaticAberration = 0.010f },
        new LensProfile { Name = "Pantalla Plana (Sin Distorsión)", K1 = 0.00f, K2 = 0.00f, Scale = 1.00f, IpdMm = 63.0f, VerticalOffset = 0.0f, ChromaticAberration = 0.000f },
        new LensProfile { Name = "Personalizado", K1 = 0.26f, K2 = 0.10f, Scale = 1.02f, IpdMm = 63.0f, VerticalOffset = 0.0f, ChromaticAberration = 0.010f },
        // Shinecon's G06 Cardboard QR (wwgc.page.link/FNC5V), bottom alignment, 50 degrees per side.
        new LensProfile { Name = "Shinecon SC-G06", K1 = 0.396f, K2 = -0.029f, Scale = 1, IpdMm = 62,
            ScreenToLensMm = 40, TrayToLensMm = 30.8f, FieldOfViewDegrees = 100 }
    };

    public CaptureSourceMode SourceMode { get; set; } = CaptureSourceMode.SteamVR;
    public int MonitorIndex { get; set; } = 0;
    public Sbs3DMode SbsMode { get; set; } = Sbs3DMode.PassThrough;

    public int ResolutionPresetIndex { get; set; } = 0; // 2560x1440 default!
    public int TargetWidth { get; set; } = 2560;
    public int TargetHeight { get; set; } = 1440;
    public int TargetFps { get; set; } = 60;
    public VideoCodec Codec { get; set; } = VideoCodec.H264;

    // Read the previous boolean setting without saving two competing preferences.
    [System.Text.Json.Serialization.JsonPropertyName("UseH264")]
    public bool LegacyH264 { init => Codec = value ? VideoCodec.H264 : VideoCodec.Jpeg; }
    public int BitrateMbps { get; set; } = 80;
    public int JpegQuality { get; set; } = 85;
    public int ViewerSharpness { get; set; } = 30;
    public bool EnableSpatialTracking { get; set; } = true;
    public bool AllowCameraControllers { get; set; }
    public bool StreamAudio { get; set; } = true;

    public int LensProfileIndex { get; set; } = 0;
    public float LensK1 { get; set; } = 0.34f;
    public float LensK2 { get; set; } = 0.14f;
    public float LensScale { get; set; } = 1.00f;
    public float IpdMm { get; set; } = 63.0f;
    public float VerticalOffset { get; set; } = 0.0f;
    public float ChromaticAberration { get; set; } = 0.012f;

    public float GyroSmoothing { get; set; } = 0.20f;
    public bool NeckModelEnabled { get; set; } = true;
    public bool MouseLookEnabled { get; set; } = false;
    public float MouseLookSensitivity { get; set; } = 1.4f;
    public bool MouseLookInvertY { get; set; } = false;

    public float SteamVrFovDegrees { get; set; } = 100.0f;
    public float SteamVrRenderScale { get; set; } = 1.0f;

    public int HttpPort { get; set; } = 8080;
    public int HttpsPort { get; set; } = 8443;
    public string PreferredIp { get; set; } = "";

    private static string ConfigPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "AuraVR", "config.json");

    public static AppConfig Load()
    {
        try
        {
            if (File.Exists(ConfigPath))
            {
                var json = File.ReadAllText(ConfigPath);
                var cfg = JsonSerializer.Deserialize<AppConfig>(json);
                if (cfg != null) return cfg;
            }
        }
        catch { }
        return new AppConfig();
    }

    public void Save()
    {
        try
        {
            var dir = Path.GetDirectoryName(ConfigPath)!;
            Directory.CreateDirectory(dir);
            var json = JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(ConfigPath, json);
        }
        catch { }
    }
}
