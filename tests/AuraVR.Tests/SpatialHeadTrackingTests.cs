using System;
using System.Numerics;
using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class SpatialHeadTrackingTests
{
    [Fact]
    public void MetricMovementIsAlignedToTheRoomAndUsesTheCalibratedEyes()
    {
        var tracking = new SpatialHeadTracking();
        var yaw = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI / 3);
        var mount = Quaternion.CreateFromAxisAngle(Vector3.UnitZ, .1f);
        var offset = new Vector3(.045f, -.03f, .11f);
        var start = new SpatialCameraSample(0, 8000, new(1, .5f, 2), yaw, offset, mount);
        Assert.True(tracking.Observe(start, 8, out var first));
        Nearly(new(0, 1.65f, 0), first.Head.Position);
        Nearly(Vector3.Transform(offset, first.Camera.Rotation), first.Head.Position - first.Camera.Position);
        Assert.True(MathF.Abs(Quaternion.Dot(first.Head.Rotation, first.Camera.Rotation * mount)) > .9999f);
        var shift = new Vector3(.18f, .11f, -.14f);
        SpatialHeadSample latest = default;
        for (int i = 1; i <= 11; i++)
        {
            var measured = start.Position + Vector3.Transform(shift * Math.Min(i / 4f, 1), yaw);
            Assert.True(tracking.Observe(start with { CaptureMs = i * 45, Position = measured }, i * 45 + 8, out latest));
        }
        Nearly(shift, latest.Head.Position - first.Head.Position);
        Nearly(shift, latest.Camera.Position - first.Camera.Position);
        Assert.True(latest.LinearVelocity.Length() < .02f);
    }

    [Fact]
    public void LossHoldsPositionWhileGyroscopeRotatesAndReacquisitionRejectsASpike()
    {
        var tracking = new SpatialHeadTracking();
        var sample = new SpatialCameraSample(100, 5000, new(0, 0, 1), Quaternion.Identity,
            new(.01f, 0, .10f), Quaternion.Identity);
        tracking.AddGyro(Quaternion.Identity, sample.CaptureMs);
        Assert.True(tracking.Observe(sample, 105, out var first));
        Assert.True(tracking.HasPosition(260));
        Assert.False(tracking.HasPosition(410));
        var turned = Quaternion.CreateFromAxisAngle(Vector3.UnitY, .25f);
        var fallback = tracking.Fallback(new HeadPoseOutput
        {
            Position = new(2, 2, 2), Rotation = turned, AngularVelocity = Vector3.UnitY
        });
        Nearly(first.Head.Position, fallback.Head.Position);
        Assert.Equal(Vector3.Zero, fallback.LinearVelocity);
        Assert.True(MathF.Abs(Quaternion.Dot(turned, fallback.Head.Rotation)) > .9999f);
        Assert.False(tracking.Observe(sample with { CaptureMs = 410, Position = new(1, 0, 1) }, 415, out _));
        Assert.True(tracking.Observe(sample with { CaptureMs = 460, Position = new(1, 0, 1) }, 465, out var returned));
        Assert.InRange(Vector3.Distance(returned.Head.Position, first.Head.Position), .1f, .24f);
        Assert.False(tracking.Observe(sample with { CaptureMs = 405 }, 480, out _));
        tracking.Reset();
        Assert.True(tracking.Observe(sample with { CaptureMs = 500, Position = new(1, 0, 1) }, 505, out var recentred));
        Nearly(new(0, 1.65f, 0), recentred.Head.Position);
    }

    [Fact]
    public void ReacquisitionStartsFromTheOrientationAlreadyShownByTheGyroscope()
    {
        var tracking = new SpatialHeadTracking();
        var camera = new SpatialCameraSample(0, 0, new(0, 0, 1), Quaternion.Identity, Vector3.Zero, Quaternion.Identity);
        Assert.True(tracking.Observe(camera, 0, out _));
        tracking.LosePosition();
        var turned = Quaternion.CreateFromAxisAngle(Vector3.UnitY, .64f);
        var fallback = tracking.Fallback(new HeadPoseOutput { Rotation = turned });
        Assert.True(tracking.Observe(camera with { CaptureMs = 400, Rotation = turned }, 404, out var returned));
        Assert.True(MathF.Abs(Quaternion.Dot(returned.Head.Rotation, fallback.Head.Rotation)) > .9999f);
        Nearly(fallback.Head.Position, returned.Head.Position);
    }

    [Fact]
    public void BrowserGyroAndAndroidCameraAlignOnServerTimeAndReconnectKeepsTheWorld()
    {
        const double androidTime = 250_000;
        const double pcTime = 12_000;
        var tracking = new SpatialHeadTracking();
        var browserYaw = Quaternion.CreateFromAxisAngle(Vector3.UnitY, .5f);
        tracking.AddGyro(browserYaw, pcTime);
        var native = new SpatialCameraSample(androidTime, 40_000, new(.2f, 0, 1),
            Quaternion.Identity, Vector3.Zero, Quaternion.Identity);
        Assert.True(tracking.Observe(native, pcTime + 40, out var first));
        Assert.True(tracking.Observe(native with { CaptureMs = androidTime + 50, Position = new(.22f, 0, 1) },
            pcTime + 90, out var moved));
        Assert.True(moved.Head.Position.X > first.Head.Position.X);
        tracking.LosePosition();
        var fallback = tracking.Fallback(new HeadPoseOutput { Rotation = browserYaw });
        Nearly(moved.Head.Position, fallback.Head.Position);
        Assert.InRange(MathF.Abs(Quaternion.Dot(Quaternion.Identity, fallback.Head.Rotation)), .9999f, 1);

        tracking.BeginSource();
        var restarted = native with
        {
            CaptureMs = 78,
            Position = new(-2, 0, 5),
            Rotation = Quaternion.CreateFromAxisAngle(Vector3.UnitX, .25f)
        };
        Assert.True(tracking.Observe(restarted, pcTime + 140, out var reconnected));
        Nearly(fallback.Head.Position, reconnected.Head.Position);
        Assert.InRange(MathF.Abs(Quaternion.Dot(reconnected.Head.Rotation, fallback.Head.Rotation)), .9999f, 1);
        Assert.True(tracking.RotateWithoutPosition(restarted with
        {
            CaptureMs = 101, Rotation = Quaternion.CreateFromAxisAngle(Vector3.UnitY, .3f)
        }, out var nativeGyro));
        Assert.False(tracking.HasPosition(pcTime + 155));
        Assert.Equal(Vector3.Zero, nativeGyro.LinearVelocity);
        Nearly(reconnected.Head.Position, nativeGyro.Head.Position);
        Assert.InRange(MathF.Abs(Quaternion.Dot(nativeGyro.Head.Rotation, fallback.Head.Rotation)), .98f, .995f);
    }

    private static void Nearly(Vector3 expected, Vector3 actual) =>
        Assert.InRange(Vector3.Distance(expected, actual), 0, .002f);
}
