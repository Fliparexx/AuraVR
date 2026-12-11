using System;
using System.Buffers.Binary;
using System.Collections.Generic;

namespace AuraVR.Server.Core;

internal readonly record struct VioCapturePose(double CaptureMs, double LocalCaptureMs, HeadPoseOutput Camera);

// Shared Android camera/IMU capture stamps are the keys. The local timestamp is
// used only to reject stale data, never to substitute a different camera pose.
internal sealed class VioCaptureTimeline
{
    public const int FrameHeaderSize = 20;
    public const int MaxPacketSize = 512 * 1024;
    public const double MaxHandAgeMs = 320;
    private const int Capacity = 64;
    private readonly Dictionary<double, VioCapturePose> _poses = new(Capacity);
    private readonly Queue<double> _order = new(Capacity);

    public void Add(VioCapturePose pose)
    {
        if (_poses.TryAdd(pose.CaptureMs, pose))
        {
            _order.Enqueue(pose.CaptureMs);
            if (_order.Count > Capacity) _poses.Remove(_order.Dequeue());
        }
    }

    public bool TryGet(double captureMs, double nowMs, out VioCapturePose pose) =>
        _poses.TryGetValue(captureMs, out pose) && nowMs - pose.LocalCaptureMs is >= 0 and <= MaxHandAgeMs;

    public void Clear()
    {
        _poses.Clear();
        _order.Clear();
    }

    public static bool TryReadFrame(ReadOnlySpan<byte> bytes, out double captureMs)
    {
        captureMs = default;
        if (bytes.Length is < FrameHeaderSize + 4 or > MaxPacketSize || bytes[0] != 0x14 || bytes[1] > 1 ||
            bytes[FrameHeaderSize] != 0xff || bytes[FrameHeaderSize + 1] != 0xd8 ||
            bytes[^2] != 0xff || bytes[^1] != 0xd9) return false;
        captureMs = BinaryPrimitives.ReadDoubleLittleEndian(bytes[8..]);
        float focal = BinaryPrimitives.ReadSingleLittleEndian(bytes[16..]);
        return double.IsFinite(captureMs) && captureMs >= 0 && focal is > .05f and < 5f;
    }
}
