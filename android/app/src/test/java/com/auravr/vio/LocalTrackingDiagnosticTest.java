package com.auravr.vio;

import java.util.concurrent.atomic.AtomicLong;
import org.junit.Test;
import static org.junit.Assert.*;

public class LocalTrackingDiagnosticTest {
    @Test public void measuresTravelAndRetainsFirstLossAfterRecovery() {
        var now = new AtomicLong(1_000_000_000L);
        var d = new LocalTrackingDiagnostic(now::get);
        double[] pose = new double[11];
        pose[6] = 1;
        assertFalse(d.zero());
        d.frame(now.get(), now.get(), pose, 0);
        assertTrue(d.zero());
        pose[0] = 0.3;
        now.addAndGet(30_000_000);
        d.frame(now.get(), now.get(), pose, 0);
        assertTrue(d.summary().contains("30.0 cm"));
        d.frame(now.get(), now.get(), pose, 3);
        assertFalse(d.canZero());
        d.frame(now.get(), now.get(), pose, 0);
        d.finish("Terminada");
        assertFalse(d.zero());
        assertTrue(d.report().contains("menos de 12"));
        assertTrue(d.report().contains("pérdidas 1"));
    }
}
