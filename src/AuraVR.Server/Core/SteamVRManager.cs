using System;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace AuraVR.Server.Core;

public class SteamVRStatus
{
    public bool SteamVRFound { get; set; }
    public string SteamVRPath { get; set; } = "";
    public string DriverPackagePath { get; set; } = "";
    public bool DriverPackageReady { get; set; }
    public bool DriverRegistered { get; set; }
    public bool DriverForced { get; set; }
    public bool BackupExists { get; set; }
    public string CurrentForcedDriver { get; set; } = "";
}

public static class SteamVRManager
{
    public static string? FindSteamVRPath()
    {
        var runtimePath = ReadOpenVRPath("runtime");
        if (runtimePath != null && File.Exists(Path.Combine(runtimePath, "bin", "win64", "vrpathreg.exe")))
            return runtimePath;

        var candidates = new[]
        {
            @"C:\Program Files (x86)\Steam\steamapps\common\SteamVR",
            @"C:\Program Files\Steam\steamapps\common\SteamVR",
            @"D:\SteamLibrary\steamapps\common\SteamVR",
            @"E:\SteamLibrary\steamapps\common\SteamVR"
        };

        foreach (var c in candidates)
        {
            if (Directory.Exists(c) && File.Exists(Path.Combine(c, "bin", "win64", "vrpathreg.exe")))
                return c;
        }

        try
        {
            using var uninstall = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 250820");
            if (uninstall?.GetValue("InstallLocation") is string install &&
                File.Exists(Path.Combine(install, "bin", "win64", "vrpathreg.exe")))
                return install;
        }
        catch { }

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam");
            if (key?.GetValue("SteamPath") is string steamPath)
            {
                var p = Path.Combine(steamPath.Replace('/', '\\'), "steamapps", "common", "SteamVR");
                if (Directory.Exists(p)) return p;
            }
        }
        catch { }

        return null;
    }

    public static string? FindDriverPackagePath()
    {
        var candidates = new[]
        {
            Path.Combine(AppContext.BaseDirectory, "driver_package", "auravr"),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "driver_package", "auravr")),
            Path.GetFullPath(Path.Combine(Environment.CurrentDirectory, "driver_package", "auravr"))
        };
        foreach (var c in candidates)
        {
            if (File.Exists(Path.Combine(c, "bin", "win64", "driver_auravr.dll")))
                return c;
        }
        return null;
    }

    private static string GetOpenVRPathsFile() => Environment.GetEnvironmentVariable("VR_PATHREG_OVERRIDE") ?? Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "openvr", "openvrpaths.vrpath");

    private static string? ReadOpenVRPath(string key)
    {
        var openvrPaths = GetOpenVRPathsFile();
        if (File.Exists(openvrPaths))
        {
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(openvrPaths));
                var cfgArr = node?[key]?.AsArray();
                if (cfgArr != null && cfgArr.Count > 0)
                {
                    var cfgDir = cfgArr[0]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(cfgDir))
                        return cfgDir;
                }
            }
            catch { }
        }
        return null;
    }

    private static string? GetSteamVRSettingsFile(string? steamVrPath)
    {
        var configDir = Environment.GetEnvironmentVariable("VR_CONFIG_PATH") ?? ReadOpenVRPath("config");
        if (configDir != null) return Path.Combine(configDir, "steamvr.vrsettings");
        return steamVrPath == null ? null :
            Path.GetFullPath(Path.Combine(steamVrPath, "..", "..", "..", "config", "steamvr.vrsettings"));
    }

    private static void ChangeDriverRegistration(string steamVrPath, string operation, string driverPath)
    {
        var psi = new ProcessStartInfo(Path.Combine(steamVrPath, "bin", "win64", "vrpathreg.exe"))
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        psi.ArgumentList.Add(operation);
        psi.ArgumentList.Add(driverPath);
        using var process = Process.Start(psi) ?? throw new IOException(UiText.T("No se pudo abrir vrpathreg.exe."));
        var stderr = process.StandardError.ReadToEndAsync();
        var stdout = process.StandardOutput.ReadToEndAsync();
        if (!process.WaitForExit(5000))
        {
            process.Kill();
            throw new IOException(UiText.T("SteamVR tardó demasiado en actualizar el registro del controlador."));
        }
        if (process.ExitCode != 0)
            throw new IOException($"vrpathreg ({process.ExitCode}) {stderr.GetAwaiter().GetResult()} {stdout.GetAwaiter().GetResult()}".Trim());
    }

    private static void WriteSettings(string path, JsonObject settings)
    {
        var temp = path + $".auravr.{Guid.NewGuid():N}.tmp";
        try
        {
            File.WriteAllText(temp, settings.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(temp, path, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
    }

    public static bool IsRunning()
    {
        var processes = Process.GetProcessesByName("vrserver");
        foreach (var process in processes) process.Dispose();
        return processes.Length != 0;
    }

    public static SteamVRStatus GetStatus()
    {
        var st = new SteamVRStatus();
        var svPath = FindSteamVRPath();
        st.SteamVRFound = svPath != null;
        st.SteamVRPath = svPath ?? "";

        var drvPath = FindDriverPackagePath();
        st.DriverPackagePath = drvPath ?? "";
        st.DriverPackageReady = drvPath != null;

        var pathsFile = GetOpenVRPathsFile();
        if (File.Exists(pathsFile) && drvPath != null)
        {
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(pathsFile));
                var ext = node?["external_drivers"]?.AsArray();
                if (ext != null)
                {
                    foreach (var item in ext)
                    {
                        var val = item?.GetValue<string>() ?? "";
                        if (string.Equals(Path.GetFullPath(val), Path.GetFullPath(drvPath), StringComparison.OrdinalIgnoreCase))
                        {
                            st.DriverRegistered = true;
                            break;
                        }
                    }
                }
            }
            catch { }
        }

        var settingsFile = GetSteamVRSettingsFile(svPath);
        if (!string.IsNullOrEmpty(settingsFile) && File.Exists(settingsFile))
        {
            st.BackupExists = File.Exists(settingsFile + ".auravr.bak");
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(settingsFile));
                var forced = node?["steamvr"]?["forcedDriver"]?.GetValue<string>() ?? "";
                st.CurrentForcedDriver = forced;
                st.DriverForced = string.Equals(forced, "auravr", StringComparison.OrdinalIgnoreCase);
            }
            catch { }
        }

        return st;
    }

    public static (bool ok, string message) InstallAndActivateDriver(AppConfig cfg)
    {
        if (IsRunning()) return (false, UiText.T("Cierra SteamVR antes de activar el controlador AuraVR."));
        var svPath = FindSteamVRPath();
        if (svPath == null) return (false, UiText.T("No se encontró SteamVR en el equipo."));
        var drvPath = FindDriverPackagePath();
        if (drvPath == null) return (false, UiText.T("No se encontró driver_auravr.dll en driver_package\\auravr."));

        var settingsFile = GetSteamVRSettingsFile(svPath);
        if (settingsFile == null || !Directory.Exists(Path.GetDirectoryName(settingsFile)))
            return (false, UiText.T("Abre y cierra SteamVR una vez para que cree su configuración."));
        bool registered = GetStatus().DriverRegistered;
        try
        {
            var root = File.Exists(settingsFile) ? JsonNode.Parse(File.ReadAllText(settingsFile))!.AsObject() : new JsonObject();
            var bak = settingsFile + ".auravr.bak";
            if (!File.Exists(bak))
                File.WriteAllText(bak, root.ToJsonString());

            var steamvrObj = root["steamvr"]?.AsObject() ?? new JsonObject();
            steamvrObj["activateMultipleDrivers"] = true;
            steamvrObj["forcedDriver"] = "auravr";
            root["steamvr"] = steamvrObj;

            var drvObj = root["driver_auravr"]?.AsObject() ?? new JsonObject();
            drvObj["enable"] = true;
            drvObj["loadPriority"] = 100;
            drvObj["windowWidth"] = cfg.TargetWidth;
            drvObj["windowHeight"] = cfg.TargetHeight;
            drvObj["displayFrequency"] = (double)cfg.TargetFps;
            drvObj["fovDegrees"] = (double)cfg.SteamVrFovDegrees;
            drvObj["ipdMeters"] = cfg.IpdMm / 1000d;
            drvObj["renderScale"] = (double)cfg.SteamVrRenderScale;
            root["driver_auravr"] = drvObj;

            if (!registered) ChangeDriverRegistration(svPath, "adddriver", drvPath);
            try
            {
                WriteSettings(settingsFile, root);
            }
            catch
            {
                if (!registered) ChangeDriverRegistration(svPath, "removedriver", drvPath);
                throw;
            }
            return (true, $"{UiText.T("AuraVR activado")} ({cfg.TargetWidth}×{cfg.TargetHeight} a {cfg.TargetFps} Hz).");
        }
        catch (Exception ex) { return (false, $"{UiText.T("No se pudo activar AuraVR.")} {ex.Message}"); }
    }

    public static (bool ok, string message) RestorePreviousDriver()
    {
        if (IsRunning()) return (false, UiText.T("Cierra SteamVR antes de restaurar el controlador anterior."));
        var svPath = FindSteamVRPath();
        var drvPath = FindDriverPackagePath();
        try
        {
            var settingsFile = GetSteamVRSettingsFile(svPath);
            if (settingsFile != null && File.Exists(settingsFile + ".auravr.bak"))
            {
                var prior = JsonNode.Parse(File.ReadAllText(settingsFile + ".auravr.bak"))!.AsObject();
                var current = File.Exists(settingsFile) ? JsonNode.Parse(File.ReadAllText(settingsFile))!.AsObject() : new JsonObject();
                var steamvr = current["steamvr"]?.AsObject() ?? new JsonObject();
                foreach (string key in new[] { "forcedDriver", "activateMultipleDrivers", "forceFadeOnBadTracking" })
                {
                    var previous = prior["steamvr"]?[key];
                    if (previous != null) steamvr[key] = previous.DeepClone();
                    else steamvr.Remove(key);
                }
                current["steamvr"] = steamvr;
                if (prior["driver_auravr"] is { } aura) current["driver_auravr"] = aura.DeepClone();
                else current.Remove("driver_auravr");
                WriteSettings(settingsFile, current);
                if (svPath != null && drvPath != null && GetStatus().DriverRegistered)
                    ChangeDriverRegistration(svPath, "removedriver", drvPath);
                File.Delete(settingsFile + ".auravr.bak");
                return (true, UiText.T("Configuración anterior de SteamVR restaurada."));
            }
            if (GetStatus().DriverForced)
                return (false, UiText.T("Falta el respaldo del controlador anterior de SteamVR."));
            if (svPath != null && drvPath != null && GetStatus().DriverRegistered)
                ChangeDriverRegistration(svPath, "removedriver", drvPath);
            return (true, UiText.T("AuraVR está desregistrado."));
        }
        catch (Exception ex) { return (false, $"{UiText.T("No se pudo restaurar SteamVR.")} {ex.Message}"); }
    }

    public static bool LaunchSteamVR()
    {
        try
        {
            var svPath = FindSteamVRPath();
            if (svPath != null)
            {
                var vrstartup = Path.Combine(svPath, "bin", "win64", "vrstartup.exe");
                if (File.Exists(vrstartup))
                {
                    Process.Start(new ProcessStartInfo(vrstartup) { UseShellExecute = true });
                    return true;
                }
            }
            Process.Start(new ProcessStartInfo("steam://run/250820") { UseShellExecute = true });
            return true;
        }
        catch
        {
            return false;
        }
    }
}
