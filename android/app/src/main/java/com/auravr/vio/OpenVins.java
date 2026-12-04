// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

final class OpenVins {
    static { System.loadLibrary("auravr_vio"); }
    private OpenVins() {}

    static native long create(String folder, double[] metadata, boolean shareHands);
    static native void imu(long handle, double seconds, float ax, float ay, float az, float gx, float gy, float gz);
    static native int camera(long handle, double seconds, byte[] luma, double[] output);
    static native byte[] jpeg(long handle, byte[] nv21);
    static native void destroy(long handle);
}
