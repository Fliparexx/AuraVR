using System.Numerics;
using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class BodyTrackingTests
{
    private static readonly TorsoFrame Center = new(0, .1f, .25f);
    private static readonly HeadPoseOutput Gyro = new() { Position = new(0, 1.65f, 0), Rotation = Quaternion.Identity };

    [Theory]
    [InlineData(.3f, 0, 0)]
    [InlineData(-.3f, 0, 0)]
    [InlineData(0, -.4f, 0)]
    [InlineData(0, .2f, 0)]
    [InlineData(0, 0, -.3f)]
    [InlineData(0, 0, .3f)]
    public void RecoversMetricMotionWithKnownProjection(float x, float y, float z)
    {
        var body = new BodyTracking(Center, 2, .5f);
        var sample = new TorsoFrame(x / (2 + z), (.2f + y) / (2 + z), .5f / (2 + z));
        for (int i = 0; i < 60; i++) body.Observe(sample, i * 33);
        var view = body.Apply(Gyro, 1980);
        Assert.True(Vector3.Distance(view.Head.Position - Gyro.Position, new(x, y, z)) < .012f);
        Assert.Equal(view.Camera.Position, view.Head.Position);
        body.Recenter();
        Assert.Equal(Gyro.Position, body.Apply(Gyro, 1990).Head.Position);
    }

    [Fact]
    public void TurningDoesNotRotateDisplacementAndLossHoldsUntilConfirmed()
    {
        var body = new BodyTracking(Center, 2, .5f);
        for (int i = 0; i < 40; i++) body.Observe(Center with { Right = .15f }, i * 33);
        var held = body.Offset;
        for (int i = 0; i <= 36; i++)
        {
            var pose = Gyro;
            pose.Rotation = Quaternion.CreateFromAxisAngle(Vector3.UnitY, i * MathF.PI / 18);
            var result = body.Apply(pose, 1320 + 10*i);
            Assert.Equal(pose.Rotation, result.Head.Rotation);
            Assert.True(Vector3.Distance(held, result.Head.Position - Gyro.Position) < .003f);
        }
        Assert.False(body.Tracking(1800));
        body.Observe(Center with { Scale = float.NaN }, 1870);
        body.Observe(Center, 1900);
        body.Observe(Center, 1920);
        Assert.Equal(held, body.Offset);
        body.Observe(Center, 1940);
        Assert.True(body.Tracking(1940));
        Assert.InRange(body.Offset.X, held.X - .075f, held.X);
    }

    [Fact]
    public void ExplicitRecenterRotatesAxesWhenFacingRight()
    {
        var body = new BodyTracking(Center, 2, .5f);
        body.Recenter(Quaternion.CreateFromAxisAngle(Vector3.UnitY, -MathF.PI / 2));
        for (int i = 0; i < 50; i++) body.Observe(Center with { Right = .15f }, i * 33);
        var result = body.Apply(Gyro, 1650);
        Assert.InRange(result.Head.Position.Z, -.31f, -.28f);
    }
}
