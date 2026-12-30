// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

/** Frame timestamps have no guaranteed epoch. Keep capture intervals on the elapsed clock. */
final class ArFrameClock {
    private long minimumDelta = Long.MAX_VALUE, previous, lastCapture;

    long sample(long raw, long now, boolean realtime) {
        if (raw <= 0 || raw <= previous) return 0;
        minimumDelta = Math.min(minimumDelta, now - raw);
        long capture = realtime ? raw : raw + minimumDelta;
        if (capture <= lastCapture || capture > now + 5_000_000L) return 0;
        previous = raw;
        lastCapture = capture;
        return capture;
    }

    static int state(boolean valid, boolean hadPose, long ageNs) {
        return valid && ageNs <= 250_000_000L && ageNs >= -5_000_000L ? 1 : hadPose ? 0 : 2;
    }
}
