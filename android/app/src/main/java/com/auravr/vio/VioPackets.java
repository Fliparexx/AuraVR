// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import okhttp3.WebSocket;
import okio.ByteString;

final class VioPackets {
    private VioPackets() {}

    static void pose(WebSocket socket, int state, long timestamp, long now, double[] values, float[] mount) {
        if (socket == null) return;
        if (socket.queueSize() > 512_000) {
            // Old positional packets must never build up behind image traffic.
            socket.cancel();
            return;
        }
        ByteBuffer packet = ByteBuffer.allocate(72).order(ByteOrder.LITTLE_ENDIAN);
        packet.put((byte)0x12).put((byte)state).putShort((short)0);
        packet.putInt((int)Math.min(330_000, Math.max(0, (now - timestamp) / 1000)));
        packet.putDouble(timestamp / 1_000_000.0);
        for (int index = 0; index < 7; index++)
            packet.putFloat(values == null ? (index == 6 ? 1f : 0f) : (float)values[index]);
        for (float value : mount) packet.putFloat(value);
        socket.send(ByteString.of(packet.array()));
    }

    static void frame(WebSocket socket, long timestamp, float focal, byte[] jpeg, boolean detectionOnly) {
        if (socket == null || jpeg.length > 128_000 || socket.queueSize() > 96_000) return;
        ByteBuffer packet = ByteBuffer.allocate(20 + jpeg.length).order(ByteOrder.LITTLE_ENDIAN);
        packet.put((byte)0x14).put((byte)(detectionOnly ? 1 : 0));
        packet.position(8);
        packet.putDouble(timestamp / 1_000_000.0).putFloat(focal).put(jpeg);
        socket.send(ByteString.of(packet.array()));
    }

    static float[] mount(float x, float y, float z, float yaw, float pitch, float roll) {
        float[] q = multiply(multiply(axis(yaw, 0, 1, 0), axis(pitch, 1, 0, 0)), axis(roll, 0, 0, 1));
        return new float[] {x / 100, y / 100, z / 100, q[0], q[1], q[2], q[3]};
    }

    private static float[] axis(float degrees, float x, float y, float z) {
        double halfAngle = Math.toRadians(degrees) * 0.5;
        float sine = (float)Math.sin(halfAngle);
        return new float[] {x * sine, y * sine, z * sine, (float)Math.cos(halfAngle)};
    }

    private static float[] multiply(float[] a, float[] b) {
        return new float[] {
            a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
            a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
            a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
            a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]
        };
    }
}
