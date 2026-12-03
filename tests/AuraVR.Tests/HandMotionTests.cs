using System;
using AuraVR.Server.Core;
using Xunit;

namespace AuraVR.Tests;

public class HandMotionTests
{
    [Fact]
    public void IsolatedReversedPalmDoesNotMoveControllerOrDelayButton()
    {
        var motion = new CameraHandTracking.HandMotion();
        var neutral = new NativeHandState { Flags = 1, Qw = 1, Z = -0.4f };
        motion.Filter(ref neutral, 0, 1000);
        var spike = new NativeHandState { Flags = 3, Qy = 1, Z = -1.0f };
        motion.Filter(ref spike, 33, 1035);
        Assert.Equal(neutral.Qw, spike.Qw);
        Assert.Equal(neutral.Z, spike.Z);
        Assert.Equal(3u, spike.Flags);
        motion.Filter(ref neutral, 66, 1066);
        Assert.Equal(1f, neutral.Qw);

        // A sustained turn to the very same orientation must still complete.
        for (int n = 3; n <= 24; n++)
        {
            spike = new NativeHandState { Flags = 1, Qy = 1, Z = -0.4f };
            motion.Filter(ref spike, 33 * n, 1000 + 33 * n);
        }
        Assert.InRange(Math.Abs(spike.Qy), .99f, 1.001f);
    }

    [Fact]
    public void FastSweepKeepsMovingAndBridgesOneMissingObservation()
    {
        var filter = new CameraHandTracking.HandMotion();
        var first = new NativeHandState { Flags = 1, Qw = 1, Z = -.4f };
        filter.Filter(ref first, 0, 1000);
        NativeHandState last = first;
        for (int i = 1; i <= 5; i++)
        {
            last = new NativeHandState { Flags = 3, Qw = 1, Z = -.4f, X = .17f * i };
            filter.Filter(ref last, 25 * i, 1000 + 25 * i);
        }
        Assert.InRange(last.X, .62f, .86f);
        var missing = new NativeHandState();
        filter.Filter(ref missing, 155, 1155);
        Assert.InRange(missing.X - last.X, .005f, .08f);
        Assert.Equal(1u, missing.Flags);
    }

    [Fact]
    public void FirstMissedFrameReleasesButtonsAndStickWhilePreservingThePose()
    {
        var motion = new CameraHandTracking.HandMotion();
        var tracked = new NativeHandState { Flags = 35, Qw = 1, X = .25f, Z = -.4f, StickX = .4f };
        motion.Filter(ref tracked, 0, 1000);
        var missing = new NativeHandState();
        motion.Filter(ref missing, 65, 1065);
        Assert.Equal(1u, missing.Flags);
        Assert.Equal(0f, missing.StickX);
        Assert.Equal(tracked.X, missing.X);
        missing = default;
        motion.Filter(ref missing, 160, 1160);
        Assert.Equal(1u, missing.Flags);
        Assert.Equal(0f, missing.StickX);
        Assert.Equal(tracked.X, missing.X);
        missing = default;
        motion.Filter(ref missing, 281, 1281);
        Assert.Equal(0u, missing.Flags);
    }

    [Fact]
    public void AlternatingMissesPublishButtonsOnlyOnMeasuredFrames()
    {
        var motion = new CameraHandTracking.HandMotion();
        for (int i = 0; i < 8; i++)
        {
            var hand = i % 2 == 0 ? new NativeHandState { Flags = 3, Qw = 1, Z = -.4f } : default;
            motion.Filter(ref hand, 110 * i, 1000 + 110 * i);
            Assert.Equal(i % 2 == 0 ? 3u : 1u, hand.Flags);
        }
        var release = new NativeHandState { Flags = 1, Qw = 1, Z = -.4f };
        motion.Filter(ref release, 880, 1880);
        Assert.Equal(1u, release.Flags);
    }

    [Fact]
    public void SlowCameraKeepsThePoseAcrossAMissAfterReleasingTheGesture()
    {
        var filter = new CameraHandTracking.HandMotion();
        var tracked = new NativeHandState { Flags = 3, Qw = 1, Z = -.4f };
        filter.Filter(ref tracked, 0, 1000, 190);
        var missing = new NativeHandState();
        filter.Filter(ref missing, 190, 1190, 190);
        Assert.Equal(1u, missing.Flags);
        missing = default;
        filter.Filter(ref missing, 380, 1380, 190);
        Assert.Equal(1u, missing.Flags);
        missing = default;
        filter.Filter(ref missing, 400, 1400, 190);
        Assert.Equal(0u, missing.Flags);
    }

    [Fact]
    public void OpticalPositionFollowsBriefMovementWithReleasedInputs()
    {
        var filter = new CameraHandTracking.HandMotion();
        var tracked = new NativeHandState { Flags = 3, Qw = 1, Z = -.4f };
        filter.Filter(ref tracked, 100, 1000);
        var optical = new NativeHandState
        {
            Flags = CameraHandTracking.OpticalPosition | 5, Qy = 1, X = .10f, Z = -.4f
        };
        var updated = optical;
        filter.Filter(ref updated, 180, 1080);
        Assert.Equal(1u, updated.Flags);
        Assert.Equal(1f, updated.Qw);
        Assert.InRange(updated.X, .08f, .09f);

        updated = optical;
        updated.X = .16f;
        filter.Filter(ref updated, 265, 1165);
        Assert.Equal(1u, updated.Flags);
        Assert.True(updated.X > .12f);

        updated = optical;
        filter.Filter(ref updated, 390, 1290);
        Assert.Equal(0u, updated.Flags);
        filter.Filter(ref optical, 415, 1315);
        Assert.Equal(0u, optical.Flags);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void PacketFilteringKeepsEitherHandIndependentThroughLossAndRecovery(bool primaryIsLeft)
    {
        var tracking = new CameraHandTracking();
        int direction = primaryIsLeft ? -1 : 1;
        var primary = new NativeHandState { Flags = 35, Qw = 1, X = direction * .24f, Z = -.4f, StickX = .6f };
        var other = new NativeHandState { Flags = 5, Qy = .3f, Qw = MathF.Sqrt(.91f), X = direction * -.25f, Z = -.55f };

        (NativeHandState Primary, NativeHandState Other) Step(NativeHandState first, NativeHandState second, int time)
        {
            if (primaryIsLeft) tracking.FilterHands(ref first, ref second, time, 1000 + time);
            else tracking.FilterHands(ref second, ref first, time, 1000 + time);
            return (first, second);
        }

        var unconfirmedOther = other;
        unconfirmedOther.Flags |= CameraHandTracking.OpticalPosition;
        var solo = Step(primary, unconfirmedOther, 0);
        Assert.Equal(35u, solo.Primary.Flags);
        Assert.Equal(.6f, solo.Primary.StickX);
        Assert.Equal(0u, solo.Other.Flags);

        var both = Step(primary, other, 80);
        Assert.Equal(35u, both.Primary.Flags);
        Assert.Equal(5u, both.Other.Flags);
        Assert.Equal(other.Qy, both.Other.Qy);

        var optical = primary;
        optical.Flags |= CameraHandTracking.OpticalPosition;
        optical.X += direction * .07f;
        other.X -= direction * .08f;
        var lost = Step(optical, other, 144);
        Assert.Equal(1u, lost.Primary.Flags);
        Assert.Equal(0f, lost.Primary.StickX);
        Assert.Equal(5u, lost.Other.Flags);
        Assert.NotEqual(both.Other.X, lost.Other.X);

        primary.X += direction * .27f;
        primary.Qy = MathF.Sin(.25f);
        primary.Qw = MathF.Cos(.25f);
        other.X -= direction * .03f;
        var returned = Step(primary, other, 210);
        Assert.Equal(35u, returned.Primary.Flags);
        Assert.InRange(direction * (returned.Primary.X - lost.Primary.X), .01f, .109f);
        Assert.InRange(returned.Primary.Qy, 0, .126f);
        Assert.Equal(5u, returned.Other.Flags);
        Assert.Equal(other.Qy, returned.Other.Qy, 5);

        var expired = Step(default, default, 800);
        Assert.Equal(0u, expired.Primary.Flags);
        Assert.Equal(0u, expired.Other.Flags);
        var recovered = Step(primary, other, 870);
        Assert.Equal(primary.Flags, recovered.Primary.Flags);
        Assert.Equal(other.Flags, recovered.Other.Flags);
        Assert.Equal(primary.X, recovered.Primary.X);
        Assert.Equal(other.X, recovered.Other.X);
    }

    [Fact]
    public void ANoisyDistantWristTurnRequiresConfirmationWhileButtonsStayResponsive()
    {
        var filter = new CameraHandTracking.HandMotion();
        var forward = new NativeHandState { Flags = 1, Qw = 1, Z = -.9f };
        filter.Filter(ref forward, 0, 1000);
        var turn = new NativeHandState
        {
            Flags = CameraHandTracking.DistantRotation | 3,
            Z = -.9f, Qy = MathF.Sin(.40f), Qw = MathF.Cos(.40f)
        };
        var sample = turn;
        filter.Filter(ref sample, 64, 1064);
        Assert.Equal(1f, sample.Qw);
        Assert.Equal(3u, sample.Flags);
        sample = turn;
        filter.Filter(ref sample, 128, 1128);
        Assert.InRange(sample.Qy, .20f, turn.Qy);
    }
}
