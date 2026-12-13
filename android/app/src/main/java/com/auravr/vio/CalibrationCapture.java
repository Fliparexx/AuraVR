// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.os.Handler;
import android.os.HandlerThread;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Locale;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.json.JSONObject;

/** Pairs Camera2 buffers and metadata on the capture thread, then writes them on a separate thread. */
final class CalibrationCapture {
    private static final int MAX_PENDING = 4;
    private static final int MAX_WRITES = 5;
    private static final String FRAME_HEADER = "frame_id,timestamp_ns,exposure_ns,rolling_shutter_skew_ns,"
        + "focal_length_mm,focus_distance_diopters,crop_left,crop_top,crop_right,crop_bottom,ois_mode,eis_mode,af_state\n";
    private final TreeMap<Long, byte[]> images = new TreeMap<>();
    private final TreeMap<Long, TotalCaptureResult> results = new TreeMap<>();
    private final AtomicInteger frameWrites = new AtomicInteger();
    private final StringBuilder imuBatch = new StringBuilder();
    private final StringBuilder imu = new StringBuilder("sensor,timestamp_ns,x,y,z\n");
    private final StringBuilder frames = new StringBuilder(FRAME_HEADER);
    private final HandlerThread thread = new HandlerThread("AuravrCalibrationZip");
    private final Handler worker;
    private final Handler captureHandler;
    private final Consumer<String> failed;
    private final File partial, archive;
    private final ZipOutputStream zip;
    private final JSONObject session;
    private final byte[] nv21;
    private final YuvImage jpegSource;
    private final Rect imageArea;
    private volatile String error;
    private int accepted, dropped;
    private long firstAccel, firstGyro, lastAccel, lastGyro, firstFrame, lastFrame;
    private boolean finishing;

    CalibrationCapture(File archive, JSONObject session, int width, int height,
                       Handler captureHandler, Consumer<String> failed) throws IOException {
        this.archive = archive;
        this.session = session;
        this.captureHandler = captureHandler;
        this.failed = failed;
        imageArea = new Rect(0, 0, width, height);
        nv21 = new byte[width * height * 3 / 2];
        Arrays.fill(nv21, width * height, nv21.length, (byte)128);
        jpegSource = new YuvImage(nv21, ImageFormat.NV21, width, height, null);
        partial = File.createTempFile("calibration-", ".part", archive.getParentFile());
        zip = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(partial), 128 * 1024));
        // JPEG is already compressed. Keep per-frame ZIP overhead and CPU use low.
        zip.setLevel(0);
        thread.start();
        worker = new Handler(thread.getLooper());
    }

    void sample(boolean angular, long timestamp, float x, float y, float z) {
        if (finishing || timestamp <= (angular ? lastGyro : lastAccel)) return;
        if (angular) {
            if (firstGyro == 0) firstGyro = timestamp;
            lastGyro = timestamp;
        } else {
            if (firstAccel == 0) firstAccel = timestamp;
            lastAccel = timestamp;
        }
        imuBatch.append(angular ? "gyro" : "accel").append(',').append(timestamp).append(',')
            .append(x).append(',').append(y).append(',').append(z).append('\n');
        if (imuBatch.length() >= 8192) flushSamples();
    }

    void metadata(TotalCaptureResult result) {
        Long timestamp = result.get(CaptureResult.SENSOR_TIMESTAMP);
        if (finishing || timestamp == null || timestamp <= lastFrame) return;
        results.put(timestamp, result);
        matchFrames();
        while (results.size() > 2 * MAX_PENDING) results.pollFirstEntry();
    }

    void image(long timestamp, byte[] luma) {
        if (finishing || timestamp <= lastFrame || firstAccel == 0 || firstGyro == 0 ||
            timestamp <= Math.max(firstAccel, firstGyro)) return;
        images.put(timestamp, luma);
        matchFrames();
    }

    int frameCount() { return accepted; }

    private void matchFrames() {
        while (!images.isEmpty()) {
            long timestamp = images.firstKey();
            TotalCaptureResult result = results.remove(timestamp);
            if (result == null && images.size() <= MAX_PENDING) return;
            byte[] luma = images.pollFirstEntry().getValue();
            results.headMap(timestamp, false).clear();
            if (result == null || frameWrites.get() >= MAX_WRITES) { dropped++; continue; }
            int id = ++accepted;
            if (firstFrame == 0) firstFrame = timestamp;
            lastFrame = timestamp;
            String metadata = frameRow(id, timestamp, result);
            frameWrites.incrementAndGet();
            worker.post(() -> {
                try {
                    if (error != null) return;
                    ZipEntry entry = new ZipEntry(String.format(Locale.ROOT, "frames/%06d.jpg", id));
                    zip.putNextEntry(entry);
                    System.arraycopy(luma, 0, nv21, 0, luma.length);
                    if (!jpegSource.compressToJpeg(imageArea, 96, zip)) throw new IOException(I18n.t("No se pudo comprimir un fotograma."));
                    zip.closeEntry();
                    frames.append(metadata);
                } catch (IOException | RuntimeException problem) {
                    fail(problem);
                } finally {
                    frameWrites.decrementAndGet();
                }
            });
        }
    }

    private static String frameRow(int id, long time, TotalCaptureResult result) {
        Rect crop = result.get(CaptureResult.SCALER_CROP_REGION);
        String cropColumns = crop == null ? ",,," : crop.left + "," + crop.top + "," + crop.right + "," + crop.bottom;
        return id + "," + time + "," + field(result.get(CaptureResult.SENSOR_EXPOSURE_TIME)) + "," +
            field(result.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW)) + "," + field(result.get(CaptureResult.LENS_FOCAL_LENGTH)) + "," +
            field(result.get(CaptureResult.LENS_FOCUS_DISTANCE)) + "," + cropColumns + "," +
            field(result.get(CaptureResult.LENS_OPTICAL_STABILIZATION_MODE)) + "," +
            field(result.get(CaptureResult.CONTROL_VIDEO_STABILIZATION_MODE)) + "," +
            field(result.get(CaptureResult.CONTROL_AF_STATE)) + "\n";
    }

    private static String field(Object value) { return value == null ? "" : value.toString(); }

    private void flushSamples() {
        String batch = imuBatch.toString();
        imuBatch.setLength(0);
        worker.post(() -> imu.append(batch));
    }

    void finish(boolean keep, Consumer<String> complete) {
        if (finishing) return;
        finishing = true;
        dropped += images.size();
        images.clear();
        results.clear();
        flushSamples();
        worker.post(() -> {
            String message = error;
            try {
                try (ZipOutputStream output = zip) {
                    if (keep && message == null) {
                        if (accepted < 15 || lastFrame >= Math.min(lastAccel, lastGyro))
                            throw new IOException(I18n.t("La grabación no contiene suficientes fotogramas cubiertos por ambos sensores."));
                        session.put("frameCount", accepted);
                        session.put("droppedFrames", dropped);
                        session.put("firstFrameNs", firstFrame);
                        session.put("lastFrameNs", lastFrame);
                        writeText(output, "session.json", session.toString());
                        writeText(output, "frames.csv", frames.toString());
                        writeText(output, "imu.csv", imu.toString());
                    }
                }
                if (keep && message == null)
                    Files.move(partial.toPath(), archive.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (Exception problem) {
                message = problem.getMessage() == null ? I18n.t("No se pudo guardar el ZIP.") : problem.getMessage();
            } finally {
                if (partial.isFile()) partial.delete();
                thread.quitSafely();
            }
            String result = message;
            captureHandler.post(() -> complete.accept(result));
        });
    }

    private static void writeText(ZipOutputStream output, String name, String text) throws IOException {
        output.putNextEntry(new ZipEntry(name));
        output.write(text.getBytes(StandardCharsets.UTF_8));
        output.closeEntry();
    }

    private void fail(Exception problem) {
        if (error != null) return;
        error = problem.getMessage() == null ? I18n.t("No se pudo escribir la captura.") : problem.getMessage();
        captureHandler.post(() -> failed.accept(error));
    }
}
