// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.content.Context;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.Image;
import android.os.SystemClock;
import com.google.ar.core.Camera;
import com.google.ar.core.CameraIntrinsics;
import com.google.ar.core.Config;
import com.google.ar.core.Frame;
import com.google.ar.core.Pose;
import com.google.ar.core.Session;
import com.google.ar.core.TrackingState;
import com.google.ar.core.exceptions.NotYetAvailableException;
import java.io.ByteArrayOutputStream;

/** Single owner of the back camera. All session calls run on the capture thread. */
final class ArCamera implements AutoCloseable {
    private final ArFrameClock clock = new ArFrameClock();
    private final ArTexture texture = new ArTexture();
    private final ByteArrayOutputStream buffer = new ByteArrayOutputStream(64000);
    private Session session;
    private boolean realtime, resumed;
    private byte[] nv21;
    private long lastImage;
    private int streak;
    int width, height, maxRate;
    long time;
    String reason;
    final double[] values = new double[11];

    void open(Context context) throws Exception {
        session = new Session(context);
        Config config = new Config(session);
        config.setPlaneFindingMode(Config.PlaneFindingMode.DISABLED);
        config.setLightEstimationMode(Config.LightEstimationMode.DISABLED);
        config.setUpdateMode(Config.UpdateMode.BLOCKING);
        session.configure(config);
        session.setCameraTextureName(texture.open());
        var selected = session.getCameraConfig();
        width = selected.getImageSize().getWidth();
        height = selected.getImageSize().getHeight();
        maxRate = selected.getFpsRange().getUpper();
        var properties = context.getSystemService(CameraManager.class)
            .getCameraCharacteristics(selected.getCameraId());
        realtime = Integer.valueOf(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME)
            .equals(properties.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE));
        session.resume();
        resumed = true;
    }

    Frame next() throws Exception {
        Frame frame = session.update();
        if (frame.getTimestamp() == 0) return null;
        long raw = frame.getAndroidCameraTimestamp();
        time = clock.sample(raw > 0 ? raw : frame.getTimestamp(),
            SystemClock.elapsedRealtimeNanos(), raw > 0 && realtime);
        if (time == 0) return null;
        Camera camera = frame.getCamera();
        boolean valid = camera.getTrackingState() == TrackingState.TRACKING;
        reason = valid ? "" : camera.getTrackingFailureReason().name();
        if (valid) {
            // Physical camera pose already matches AuraVR (+X right, +Y up, -Z forward).
            // getDisplayOrientedPose would rotate the camera relative to the raw hand image.
            Pose pose = camera.getPose();
            values[0] = pose.tx(); values[1] = pose.ty(); values[2] = pose.tz();
            values[3] = pose.qx(); values[4] = pose.qy(); values[5] = pose.qz(); values[6] = pose.qw();
            for (int i = 0; i < 7; i++) if (!Double.isFinite(values[i])) {
                reason = "INVALID_POSE";
                break;
            }
        }
        values[10] = reason.isEmpty() ? ++streak : (streak = 0);
        return frame;
    }

    record HandImage(float focal, byte[] jpeg) {}

    HandImage hands(Frame frame) {
        if (time - lastImage < 950_000_000L / Math.max(1, PalmMotion.shareFps)) return null;
        lastImage = time;
        try (Image image = frame.acquireCameraImage()) {
            int w = image.getWidth(), h = image.getHeight();
            if (image.getFormat() != ImageFormat.YUV_420_888 || (w | h) % 2 != 0) return null;
            int size = w*h;
            if (nv21 == null || nv21.length != size*3/2) nv21 = new byte[size*3/2];
            Image.Plane[] planes = image.getPlanes();
            TrackingService.copyPlane(planes[0], w, h, nv21, 0, 1);
            TrackingService.copyPlane(planes[2], w/2, h/2, nv21, size, 2);
            TrackingService.copyPlane(planes[1], w/2, h/2, nv21, size+1, 2);
            CameraIntrinsics lens = frame.getCamera().getImageIntrinsics();
            float[] center = lens.getPrincipalPoint();
            int dx = Math.min(w/8, Math.round(Math.abs(w - 2*center[0]))) & ~1;
            int dy = Math.min(h/8, Math.round(Math.abs(h - 2*center[1]))) & ~1;
            int x = center[0] > w/2f ? dx : 0, y = center[1] > h/2f ? dy : 0;
            Rect area = new Rect(x, y, x+w-dx, y+h-dy);
            float focal = lens.getFocalLength()[0] / area.width();
            if (!(focal > .1f && focal < 5)) return null;
            buffer.reset();
            if (!new YuvImage(nv21, ImageFormat.NV21, w, h, null).compressToJpeg(area, 74, buffer)
                || buffer.size() > 128000) return null;
            return new HandImage(focal, buffer.toByteArray());
        } catch (NotYetAvailableException | IllegalStateException |
                com.google.ar.core.exceptions.ResourceExhaustedException ignored) {
            return null;
        }
    }

    @Override public void close() {
        if (session == null) return;
        try { if (resumed) session.pause(); }
        finally {
            try { session.close(); }
            finally { session = null; texture.close(); }
        }
    }
}
