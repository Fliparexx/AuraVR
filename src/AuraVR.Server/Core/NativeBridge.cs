using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace AuraVR.Server.Core;

[StructLayout(LayoutKind.Sequential, Pack = 1)]
public struct NativeMonitorInfo
{
    public int Index;
    public int Left;
    public int Top;
    public int Width;
    public int Height;
    public uint LuidLow;
    public int LuidHigh;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 128)]
    public byte[] NameBytes;

    public string DisplayName
    {
        get
        {
            if (NameBytes == null) return $"Monitor {Index}";
            int len = Array.IndexOf(NameBytes, (byte)0);
            if (len < 0) len = NameBytes.Length;
            return Encoding.UTF8.GetString(NameBytes, 0, len);
        }
    }
}

[StructLayout(LayoutKind.Sequential, Pack = 1)]
public struct NativeDriverStatus
{
    public byte DriverActive;
    public uint ActiveWidth;
    public uint ActiveHeight;
    public ulong DriverFrameSeq;
    public byte UsingCpuFallback;
    public byte UsingHardwareEncoder;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 128)]
    public byte[] EncoderNameBytes;

    public string EncoderName
    {
        get
        {
            if (EncoderNameBytes == null) return "N/A";
            int len = Array.IndexOf(EncoderNameBytes, (byte)0);
            if (len < 0) len = EncoderNameBytes.Length;
            return Encoding.UTF8.GetString(EncoderNameBytes, 0, len);
        }
    }
}

public class WindowEntry
{
    public ulong Hwnd { get; set; }
    public string Title { get; set; } = "";
    public override string ToString() => Title;
}

public static class NativeBridge
{
    private const string DllName = "AuraVR.Native.dll";
    private static bool _resolverSet;

    public static void EnsureLoaded()
    {
        if (_resolverSet) return;
        _resolverSet = true;

        NativeLibrary.SetDllImportResolver(typeof(NativeBridge).Assembly, (name, asm, path) =>
        {
            if (name != DllName) return IntPtr.Zero;
            var candidates = new[]
            {
                Path.Combine(AppContext.BaseDirectory, DllName),
                Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "build", "native", DllName)),
                Path.GetFullPath(Path.Combine(Environment.CurrentDirectory, "build", "native", DllName)),
                Path.Combine(Environment.CurrentDirectory, DllName)
            };
            foreach (var c in candidates)
            {
                if (File.Exists(c) && NativeLibrary.TryLoad(c, out var handle))
                    return handle;
            }
            return IntPtr.Zero;
        });
    }

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern int AuraVR_Init();

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_Shutdown();

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    private static extern int AuraVR_EnumMonitors([Out] NativeMonitorInfo[] outList, int maxCount);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern int AuraVR_Configure(
        int sourceMode, int monitorIndex, ulong targetHwnd,
        int targetW, int targetH, int fps, int bitrateBps,
        int sbsMode, int requestedCodec, int jpegQuality,
        float ipdMeters, float fovDegrees, float renderScale);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_UpdatePose(
        double qx, double qy, double qz, double qw,
        double px, double py, double pz,
        double avx, double avy, double avz);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_UpdatePoseAt(
        double qx, double qy, double qz, double qw,
        double px, double py, double pz,
        double avx, double avy, double avz,
        double vx, double vy, double vz,
        uint sampleAgeMicros);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_ForceKeyFrame();

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_UpdateHands(uint enabled, in NativeHandState left, in NativeHandState right);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_UpdateHandsAt(uint enabled, in NativeHandState left, in NativeHandState right, uint ageMs);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_WaitFrameInterval(long ticks);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern void AuraVR_GetDriverStatus(out NativeDriverStatus outStatus);

    [DllImport(DllName, CallingConvention = CallingConvention.Cdecl)]
    public static extern int AuraVR_CaptureAndEncode(
        byte[] outBuf, int maxOutBytes, out int outBytes,
        out int outIsKey, out int outCodec, out int outWidth, out int outHeight,
        byte[] outInfo, int maxInfoLen);

    public static List<NativeMonitorInfo> GetMonitors()
    {
        EnsureLoaded();
        var arr = new NativeMonitorInfo[16];
        int count = AuraVR_EnumMonitors(arr, arr.Length);
        var list = new List<NativeMonitorInfo>();
        for (int i = 0; i < count; i++) list.Add(arr[i]);
        return list;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    public static List<WindowEntry> GetOpenWindows()
    {
        var list = new List<WindowEntry>();
        EnumWindows((hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd)) return true;
            int len = GetWindowTextLength(hWnd);
            if (len <= 0) return true;
            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            var title = sb.ToString().Trim();
            if (!string.IsNullOrEmpty(title) && title != "AuraVR 2K")
            {
                list.Add(new WindowEntry { Hwnd = (ulong)hWnd.ToInt64(), Title = title });
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
