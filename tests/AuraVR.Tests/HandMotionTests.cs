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
    public void ShortOcclusionKeepsPoseAndReleasesButtonsThenExpires()
    {
        var motion = new CameraHandTracking.HandMotion();
        var tracked = new NativeHandState { Flags = 3, Qw = 1, X = .25f, Z = -.4f };
        motion.Filter(ref tracked, 0, 1000);
        var missing = new NativeHandState();
        motion.Filter(ref missing, 65, 1065);
        Assert.Equal(1u, missing.Flags);
        Assert.Equal(tracked.X, missing.X);
        missing = default;
        motion.Filter(ref missing, 110, 1110);
        Assert.Equal(0u, missing.Flags);
    }
}
