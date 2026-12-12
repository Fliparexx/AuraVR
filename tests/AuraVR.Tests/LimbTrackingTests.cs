using AuraVR.Server.Core;
using System.Numerics;
using System.Runtime.InteropServices;
using Xunit;

namespace AuraVR.Tests;

public class LimbTrackingTests
{
    internal static BodyPoint[] Standing()
    {
        var points = new BodyPoint[33];
        for (int side = 0; side < 2; side++)
        {
            float x = side == 0 ? .18f : -.18f;
            points[11 + side] = new(x, -.5f, 0, true);
            points[13 + side] = new(x, -.2f, 0, true);
            points[15 + side] = new(x, .05f, 0, true);
            points[23 + side] = new(x, 0, 0, true);
            points[25 + side] = new(x, .42f, 0, true);
            points[27 + side] = new(x, .85f, 0, true);
            points[31 + side] = new(x, .91f, -.15f, true);
        }
        return points;
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void RaisingArmAndLegPreservesTheOtherSide(int side)
    {
        var tracker = new LimbTracking();
        var points = Standing();
        var shoulders = new Vector3(0, 1.45f, 0);
        var baseline = tracker.Update(points, shoulders, Quaternion.Identity, .5f, 1000).ToArray();
        Assert.All(baseline, pose => Assert.Equal(1u, pose.Valid));
        Assert.True(baseline[0].Position.X < 0 && baseline[1].Position.X > 0);
        points[13 + side] = points[13 + side] with { Y = -.8f };
        points[15 + side] = points[15 + side] with { Y = -1.04f };
        points[25 + side] = points[25 + side] with { Y = .1f, Z = -.36f };
        points[27 + side] = points[27 + side] with { Y = .52f, Z = -.36f };
        var raised = tracker.Update(points, shoulders, Quaternion.Identity, .5f, 1100);
        foreach (int slot in new[] { 0, 3, 5, 7 })
        {
            Assert.True(raised[slot + side].Position.Y > baseline[slot + side].Position.Y + .2f);
            Assert.Equal(baseline[slot + 1 - side].Position, raised[slot + 1 - side].Position);
            Assert.InRange(raised[slot + side].Rotation.Length(), .999f, 1.001f);
        }
    }

    [Fact]
    public void OccludedWristExpiresAndReturnsIndependently()
    {
        var tracker = new LimbTracking();
        var points = Standing();
        BodyJoint[] Sample(double now) => tracker.Update(points, Vector3.Zero, Quaternion.Identity, .5f, now);
        Sample(1000);
        points[15] = points[15] with { Visible = false };
        Assert.Equal(1u, Sample(1050)[0].Valid);
        var lost = Sample(1200);
        Assert.Equal(0u, lost[0].Valid);
        Assert.All(lost.Skip(1), pose => Assert.Equal(1u, pose.Valid));
        points[15] = points[15] with { Visible = true };
        Assert.Equal(1u, Sample(1260)[0].Valid);
    }

    [Fact]
    public void NativeBodyLayoutAndRecenterMatchTheHeadSpace()
    {
        Assert.Equal(32, Marshal.SizeOf<BodyJoint>());
        Assert.Equal(312, BodyPublisher.Size);
        var rotation = Quaternion.CreateFromAxisAngle(Vector3.UnitY, MathF.PI / 2);
        var poses = new LimbTracking().Update(Standing(), Vector3.Zero, rotation, .5f, 1000);
        Assert.InRange(poses[0].Position.Z, .179f, .181f);
    }
}
