// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.net.Uri;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

// Both the service and the bundled viewer run in this process. Retain only
// recent shared JPEGs while the user has enabled the optical-flow experiment.
final class PalmMotion {
    private static final Map<Long,byte[]> frames = new LinkedHashMap<>();
    private static boolean enabled;
    static volatile int shareFps = 15;
    static volatile int targetMaxFps;
    static synchronized void clearFrames() { frames.clear(); }
    static synchronized void enable(boolean value) {
        enabled = value;
        frames.clear();
    }
    static synchronized void remember(long ns, byte[] jpeg) {
        if (!enabled) return;
        long us = (ns + 500) / 1000;
        frames.entrySet().removeIf(entry -> us - entry.getKey() > 450000);
        frames.put(us, jpeg);
        if (frames.size() > 24) frames.remove(frames.keySet().iterator().next());
    }
    private static volatile long captureGap, exposure, lastSensor;
    static void resetCapture() {
        captureGap = exposure = lastSensor = 0;
    }
    static void capture(long timestamp, long exposureNs) {
        captureGap = timestamp - lastSensor;
        exposure = exposureNs;
        lastSensor = timestamp;
    }
    static native float[] estimate(byte[] previous, byte[] current, float[] anchors);

    static WebResourceResponse request(Uri uri) {
        String result = "null";
        try {
            if (uri.getQueryParameter("fast") != null) {
                shareFps = "1".equals(uri.getQueryParameter("fast")) ? 30 : 15;
            } else if (uri.getQueryParameter("rate") != null) {
                int rate = Integer.parseInt(uri.getQueryParameter("rate"));
                if (rate == 15 || rate == 30 || rate == 60) shareFps = rate;
            } else if (uri.getQueryParameter("stats") != null) {
                long age = android.os.SystemClock.elapsedRealtimeNanos() - lastSensor;
                if (age >= 0 && age < 1000000000L && captureGap > 0 && captureGap < 1000000000L)
                    result = "[" + (1e9 / captureGap) + "," + exposure / 1e6 + "," + targetMaxFps + "]";
            } else if (uri.getQueryParameter("enable") != null) {
                enable("1".equals(uri.getQueryParameter("enable")));
            } else {
                long a = Long.parseLong(uri.getQueryParameter("a"));
                long b = Long.parseLong(uri.getQueryParameter("b"));
                byte[] previous, current;
                synchronized (PalmMotion.class) {
                    previous = frames.get(a);
                    current = frames.get(b);
                }
                if (previous != null && current != null && b > a && b-a <= 220000) {
                    String[] values = uri.getQueryParameter("p").split(",");
                    if (values.length == 10) {
                        float[] anchors = new float[10];
                        for (int i=0; i<10; i++) anchors[i] = Float.parseFloat(values[i]);
                        NativeMotion.load();
                        float[] shift = estimate(previous, current, anchors);
                        if (shift != null) result = "[" + shift[0] + "," + shift[1] + "]";
                    }
                }
            }
        } catch (IllegalArgumentException | NullPointerException | LinkageError ignored) { }
        return new WebResourceResponse("application/json", "utf-8", 200, "OK",
            java.util.Collections.singletonMap("Cache-Control","no-store"),
            new ByteArrayInputStream(result.getBytes(StandardCharsets.UTF_8)));
    }
    private static final class NativeMotion {
        static { System.loadLibrary("auravr_vio"); }
        static void load() { }
    }
}
