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
    public void RecenterFacingWebcamClearsOldYawAndKeepsWideArmsLateral()
    {
        var body = new BodyTracking(new TorsoFrame(0, 0, .25f), 2, .5f);
        var turn = Quaternion.CreateFromAxisAngle(Vector3.UnitY, -MathF.PI / 2);
        body.Recenter(turn);
        var points = Standing();
        for (int side = 0; side < 2; side++)
        {
            float sign = side == 0 ? 1 : -1;
            points[13+side] = new(.44f*sign, -.5f, 0, true);
            points[15+side] = new(.70f*sign, -.5f, -.1f, true);
        }
        body.ObserveFacing(points, 1000);
        body.RecenterFromViewer(turn, 1050);
        body.RecenterFromViewer(Quaternion.Identity, 1100);
        var result = new LimbTracking().Update(points, body.Shoulders, body.Axes, .5f, 1200, Quaternion.Identity);
        Assert.Equal(-.70f, result[0].Position.X, 4);
        Assert.Equal(.70f, result[1].Position.X, 4);
        Assert.Equal(-.1f, result[1].Position.Z, 4);
    }

    [Fact]
    public void ReversedTorsoLabelsAreCorrectedWithoutUncrossingRealArms()
    {
        var tracker = new LimbTracking();
        var points = Standing();
        points[15] = new(.25f,-.65f,-.24f,true);
        var first = tracker.Update(points, Vector3.Zero, Quaternion.Identity, .5f, 1000, Quaternion.Identity).ToArray();
        foreach (var index in new[]{11,13,15,23,25,27,31})
            (points[index],points[index+1]) = (points[index+1],points[index]);
        var next = tracker.Update(points, Vector3.Zero, Quaternion.Identity, .5f, 1060, Quaternion.Identity);
        for (int i=0; i<next.Length; i++) Assert.Equal(first[i].Position, next[i].Position);
        points[16] = new(-.12f,-.5f,-.3f,true);
        points[15] = new(.12f,-.5f,-.3f,true);
        var crossed = tracker.Update(points, Vector3.Zero, Quaternion.Identity, .5f, 1270, Quaternion.Identity);
        Assert.True(crossed[0].Position.X > 0 && crossed[1].Position.X < 0);
    }

    [Fact]
    public void FullTurnKeepsLeftWristOnPlayersLeftEvenWhenFacingAway()
    {
        var tracker = new LimbTracking();
        for (int degrees=0; degrees<=360; degrees+=10)
        {
            var yaw = Quaternion.CreateFromAxisAngle(Vector3.UnitY, degrees * MathF.PI / 180);
            var points = Standing();
            for (int i=0; i<points.Length; i++)
            {
                var p = Vector3.Transform(points[i].Room, yaw);
                points[i] = new(-p.X,-p.Y,p.Z,points[i].Visible);
            }
            var result = tracker.Update(points, Vector3.Zero, Quaternion.Identity, .5f, 1000+degrees*6, yaw);
            var right = Vector3.Transform(Vector3.UnitX, yaw);
            Assert.True(Vector3.Dot(result[0].Position,right) < -.15f);
            Assert.True(Vector3.Dot(result[1].Position,right) > .15f);
        }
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
