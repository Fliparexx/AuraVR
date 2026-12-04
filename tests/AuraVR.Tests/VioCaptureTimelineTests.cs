using System;
using System.Buffers.Binary;
using System.Numerics;
using System.Runtime.InteropServices;
using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class VioCaptureTimelineTests
{
    [Fact]
    public void SharedHandUsesItsExactCapturePoseAndNeverTheLatestHead()
    {
        var history = new VioCaptureTimeline();
        double androidTime = 8_000_133.375;
        var rotation = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI / 2);
        history.Add(new(androidTime, 100, new HeadPoseOutput { Position = new(1, 2, 3), Rotation = rotation }));
        history.Add(new(androidTime + 33, 133, new HeadPoseOutput { Position = new(9, 9, 9), Rotation = Quaternion.Identity }));
        Assert.True(history.TryGet(androidTime, 220, out var capture));
        NativeHandState hand = new() { Flags = 5, Z = -.4f, Qw = 1 };
        var buffer = new byte[40];
        MemoryMarshal.Write(buffer, in hand);
        var transformed = CameraHandTracking.ReadHand(buffer, capture.Camera.Position, capture.Camera.Rotation);
        Assert.Equal(5u, transformed.Flags);
        Assert.InRange(Vector3.Distance(new(transformed.X, transformed.Y, transformed.Z), new(.6f, 2, 3)), 0, .00001f);
        Assert.InRange(MathF.Abs(Quaternion.Dot(new(transformed.Qx, transformed.Qy, transformed.Qz, transformed.Qw), rotation)), .9999f, 1.0001f);
        Assert.False(history.TryGet(androidTime + 1, 220, out _));
        Assert.False(history.TryGet(100, 220, out _));
        Assert.False(history.TryGet(androidTime, 421, out _));
        history.Clear();
        Assert.False(history.TryGet(androidTime, 220, out _));
    }

    [Fact]
    public void FrameProtocolRejectsNonFiniteIntrinsicsAndTruncatedJpeg()
    {
        var frame = new byte[VioCaptureTimeline.FrameHeaderSize + 4];
        frame[0] = 0x14;
        BinaryPrimitives.WriteDoubleLittleEndian(frame.AsSpan(8), 981234.5675);
        BinaryPrimitives.WriteSingleLittleEndian(frame.AsSpan(16), .82f);
        frame[20] = frame[22] = 0xff;
        frame[21] = 0xd8;
        frame[23] = 0xd9;
        Assert.True(VioCaptureTimeline.TryReadFrame(frame, out var capture));
        Assert.Equal(981234.5675, capture);
        Assert.False(VioCaptureTimeline.TryReadFrame(frame.AsSpan(0, 23), out _));
        BinaryPrimitives.WriteSingleLittleEndian(frame.AsSpan(16), float.NaN);
        Assert.False(VioCaptureTimeline.TryReadFrame(frame, out _));
    }
}
