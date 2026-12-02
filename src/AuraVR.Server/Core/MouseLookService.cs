using System;
using System.Runtime.InteropServices;

namespace AuraVR.Server.Core;

public class MouseLookService
{
    private double _remX;
    private double _remY;

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public MOUSEINPUT mi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    private const uint INPUT_MOUSE = 0;
    private const uint MOUSEEVENTF_MOVE = 0x0001;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    public void ApplyHeadDelta(float deltaYawDeg, float deltaPitchDeg, float sensitivity, bool invertY)
    {
        // Looking right (negative yaw delta in right-handed Y-up) moves mouse right (+dx)
        double dx = -deltaYawDeg * 14.0 * sensitivity + _remX;
        double dy = (invertY ? deltaPitchDeg : -deltaPitchDeg) * 14.0 * sensitivity + _remY;

        int ix = (int)Math.Truncate(dx);
        int iy = (int)Math.Truncate(dy);
        _remX = dx - ix;
        _remY = dy - iy;

        if (ix == 0 && iy == 0) return;

        var inputs = new[]
        {
            new INPUT
            {
                type = INPUT_MOUSE,
                mi = new MOUSEINPUT
                {
                    dx = ix,
                    dy = iy,
                    dwFlags = MOUSEEVENTF_MOVE
                }
            }
        };
        SendInput(1, inputs, Marshal.SizeOf<INPUT>());
    }

    public void Reset()
    {
        _remX = 0;
        _remY = 0;
    }
}
