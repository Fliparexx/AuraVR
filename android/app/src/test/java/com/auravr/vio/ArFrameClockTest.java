package com.auravr.vio;

import static org.junit.Assert.*;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Test;

public class ArFrameClockTest {
    @Test public void rejectsDuplicatesAndKeepsRealCameraLatency() {
        var clock = new ArFrameClock();
        long t = 4_000_000_000L;
        assertEquals(0, clock.sample(0, t, true));
        assertEquals(t, clock.sample(t, t+50_000_000, true));
        assertEquals(0, clock.sample(t, t+60_000_000, true));
        assertEquals(0, clock.sample(t-1, t+70_000_000, true));
        assertEquals(0, clock.sample(t+100_000_000, t, true));
    }

    @Test public void unrelatedClockPreservesFrameIntervalsAndQueueAge() {
        var clock = new ArFrameClock();
        long t = 7_000_000_000L;
        assertEquals(t, clock.sample(1_000_000, t, false));
        assertEquals(t+33_000_000, clock.sample(34_000_000, t+90_000_000, false));
        assertEquals(t+66_000_000, clock.sample(67_000_000, t+400_000_000, false));
    }

    @Test public void noValidPositionDuringStartupOrLoss() {
        assertEquals(2, ArFrameClock.state(false, false, 0));
        assertEquals(1, ArFrameClock.state(true, false, 50_000_000));
        assertEquals(0, ArFrameClock.state(false, true, 33_000_000));
        assertEquals(0, ArFrameClock.state(true, true, 251_000_000));
        assertEquals(1, ArFrameClock.state(true, true, 30_000_000));
    }

    @Test public void localArMeasurementRecoversWithoutAnImuProfile() {
        var now = new AtomicLong(2_000_000_000L);
        var diagnostic = new LocalTrackingDiagnostic(now::get);
        diagnostic.arMode(640,480);
        double[] pose = new double[11];
        pose[6] = 1;
        diagnostic.arFrame(now.get(),now.get(),pose,2,"NONE");
        assertFalse(diagnostic.zero());
        diagnostic.arFrame(now.get(),now.get(),pose,1,"");
        assertTrue(diagnostic.zero());
        now.addAndGet(34_000_000);
        diagnostic.arFrame(now.get(),now.get(),pose,0,"INSUFFICIENT_LIGHT");
        assertFalse(diagnostic.canZero());
        now.addAndGet(34_000_000);
        pose[2] = -.30;
        diagnostic.arFrame(now.get(),now.get(),pose,1,"");
        assertTrue(diagnostic.summary().contains("30.0 cm"));
        assertTrue(diagnostic.report().contains("INSUFFICIENT_LIGHT"));
        assertFalse(diagnostic.report().contains("OpenVINS"));
    }
}
