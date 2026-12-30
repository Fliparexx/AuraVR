// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Locale;
import java.util.function.LongSupplier;

/** Numeric capture-time observations only. One instance per standalone test. */
final class LocalTrackingDiagnostic {
    static final long MAX_AGE_NS = 260_000_000L;
    // First seven codes are shared with OpenVins.camera's optional diagnostics.
    static final int OK = 0, INITIALIZING = 1, STALE_INPUT = 7, SLOW_ENGINE = 8,
        NO_CAMERA = 9, IMU_WAIT = 10, CLOCK_FUTURE = 11, IMU_MISSING = 12,
        AR_INITIALIZING = 13, AR_LOST = 14;
    private static final String[] REASONS = {"Posición válida", "OpenVINS aún no terminó de inicializar",
        "El estado de OpenVINS no corresponde al instante de la imagen",
        "Quedaron menos de 12 puntos visuales seguidos", "Aún no hay tres imágenes válidas seguidas",
        "El estimador devolvió una pose no finita", "La imagen está incompleta",
        "La imagen ya tenía más de 260 ms antes del cálculo", "La imagen superó 260 ms durante el cálculo",
        "Dejaron de llegar imágenes de la cámara", "Faltan muestras IMU que cubran el instante de la imagen",
        "La cámara entregó un sello de tiempo en el futuro", "Faltan eventos del acelerómetro o del giroscopio",
        "Mueve el teléfono lentamente para reconocer la habitación.", "Posición perdida · sigue el giro en el visor"};
    private final LongSupplier clock;
    private final long start;
    private final ArrayDeque<String> transitions = new ArrayDeque<>();
    private final ArrayDeque<String> samples = new ArrayDeque<>();
    private final long[] causes = new long[REASONS.length];
    private final double[] pose = new double[7];
    private final double[] origin = new double[3];
    private String mode = I18n.t("Preparando la cámara y los sensores"), firstLoss, finishMessage;
    private long cameraCount, gyroCount, accelCount, pairedImus, processed, replaced, stale, future, valid, losses, lateForPc;
    private long lastCamera, lastGyro, lastAccel, lastValid, lastProcessed, lastSample, end;
    private int lastReject, reason = -1, tracks, streak;
    private double ageMs, deltaMs = Double.NaN;
    private boolean zeroed;
    private boolean ar;
    private String arReason = "";

    LocalTrackingDiagnostic(LongSupplier clock) {
        this.clock = clock;
        start = clock.getAsLong();
        Arrays.fill(pose, Double.NaN);
    }

    synchronized void mode(int width, int height, int fps, double shift) {
        mode = format(I18n.t("%d × %d · %d FPS solicitados · desfase cámara/IMU %.2f ms"), width, height, fps, shift * 1000);
    }

    static String arHelp(String reason) {
        return switch (reason) {
            case "INSUFFICIENT_LIGHT" -> I18n.t("Enciende más luces.");
            case "INSUFFICIENT_FEATURES" -> I18n.t("Apunta a una zona con más detalles.");
            case "EXCESSIVE_MOTION" -> I18n.t("Mueve el teléfono lentamente para reconocer la habitación.");
            case "NONE" -> "";
            default -> reason;
        };
    }

    synchronized void arMode(int width, int height) {
        ar = true;
        mode = "ARCore · " + width + "×" + height;
    }

    synchronized void arFrame(long time, long now, double[] values, int state, String failure) {
        image(time, now - time);
        arReason = failure;
        frame(time, now, values, state == 1 ? OK : state == 2 ? AR_INITIALIZING : AR_LOST);
    }

    synchronized void sensor(boolean gyro, long time) {
        if (gyro) { gyroCount++; lastGyro = time; }
        else { accelCount++; lastAccel = time; }
    }

    synchronized void image(long time, long age) {
        cameraCount++;
        lastCamera = time + age;
        lastReject = age > MAX_AGE_NS ? STALE_INPUT : age < -5_000_000L ? CLOCK_FUTURE : OK;
        if (lastReject == STALE_INPUT) stale++;
        if (lastReject == CLOCK_FUTURE) future++;
    }

    synchronized void replaced() { replaced++; }
    synchronized void imu(int count) { pairedImus += count; }

    synchronized void waiting(long now) {
        if (end != 0 || now - Math.max(start, lastProcessed) <= MAX_AGE_NS ||
            (lastProcessed == 0 && now - start < 1_000_000_000L)) return;
        int cause = now - lastCamera > MAX_AGE_NS ? NO_CAMERA : lastReject;
        if (cause == OK) cause = now - lastAccel > MAX_AGE_NS || now - lastGyro > MAX_AGE_NS ? IMU_MISSING : IMU_WAIT;
        transition(cause, now);
    }

    synchronized void frame(long time, long now, double[] values, int cause) {
        if (end != 0) return;
        lastProcessed = now;
        ageMs = (now - time) / 1e6;
        if (values != null) {
            processed++;
            tracks = (int)values[7];
            deltaMs = values[9] * 1000;
            streak = (int)values[10];
        }
        causes[cause]++;
        if (cause == OK) {
            valid++;
            if ((now - time) / 1000 > 250_000) lateForPc++;
            lastValid = time;
            System.arraycopy(values, 0, pose, 0, 7);
        }
        transition(cause, now);
        if (cause == OK && now - lastSample >= 250_000_000L) {
            append(samples, stamp(time) + " " + poseText(), 720);
            lastSample = now;
        }
    }

    private void transition(int next, long now) {
        if (reason == next) return;
        String line = stamp(now) + " " + I18n.t(REASONS[next]) + (arReason.isEmpty() ? "" : " · " + arReason);
        if (reason == OK && next != OK) {
            losses++;
            line += I18n.t(" · última pose ") + stamp(lastValid) + " " + poseText();
            if (firstLoss == null) firstLoss = line;
        } else if (next == OK) line += " · " + poseText();
        append(transitions, line, 300);
        reason = next;
    }

    synchronized boolean canZero() {
        return end == 0 && reason == OK && clock.getAsLong() - lastValid <= MAX_AGE_NS;
    }

    synchronized boolean zero() {
        if (!canZero()) return false;
        System.arraycopy(pose, 0, origin, 0, 3);
        zeroed = true;
        append(transitions, stamp(lastValid) + I18n.t(" Referencia puesta a cero · ") + poseText(), 300);
        return true;
    }

    synchronized void finish(String message) {
        if (end != 0) return;
        end = clock.getAsLong();
        finishMessage = message;
    }

    synchronized String summary() {
        String phase = reason < 0 ? I18n.t("Esperando datos") : I18n.t(REASONS[reason]);
        String displacement = I18n.t("Sin posición actual");
        if (canZero()) {
            if (zeroed) {
                double x = (pose[0] - origin[0]) * 100, y = (pose[1] - origin[1]) * 100, z = (pose[2] - origin[2]) * 100;
                displacement = format(I18n.t("Desde el cero: %.1f cm · X %.1f · Y %.1f · Z %.1f"), Math.sqrt(x*x + y*y + z*z), x, y, z);
            } else displacement = I18n.t("Pulsa Poner a cero para medir el recorrido.");
        }
        if (ar) {
            String hint = arHelp(arReason);
            return mode + "\n" + (finishMessage == null ? phase : finishMessage) +
                (hint.isEmpty() || hint.equals(phase) ? "" : "\n" + hint) + "\n" + displacement +
                format("\n%.1f ms · %d / %d", ageMs, valid, cameraCount);
        }
        return (finishMessage == null ? phase : finishMessage) + "\n" + displacement +
            format(I18n.t("\nCámara %d · giroscopio %d · acelerómetro %d · %d puntos · pérdidas %d"),
                cameraCount, gyroCount, accelCount, tracks, losses);
    }

    synchronized String report() {
        long now = end != 0 ? end : clock.getAsLong();
        StringBuilder out = new StringBuilder(I18n.t("AuraVR · prueba local de cámara e IMU\n"));
        out.append(mode).append("\n").append(summary()).append(I18n.t("\nDuración ")).append(stamp(now));
        if (!ar) out.append(format(I18n.t("\nIMU interpoladas %d · imágenes sustituidas en cola %d · descartes en Camera2 por edad %d / futuro %d"),
                pairedImus, replaced, stale, future))
            .append(format(I18n.t("\nImágenes procesadas %d · poses válidas %d · última edad %.1f ms · último desfase estado/imagen %.4f ms · racha %d"),
                processed, valid, ageMs, deltaMs, streak))
            .append(I18n.t("\nPoses válidas locales por encima del límite de edad de Windows (250 ms): ")).append(lateForPc);
        out.append(I18n.t("\nPrimera pérdida tras obtener posición: ")).append(firstLoss == null ? I18n.t("ninguna registrada") : firstLoss);
        for (int i = 0; i < causes.length; i++) if (causes[i] != 0)
            out.append("\n").append(I18n.t(REASONS[i])).append(" · ").append(causes[i]);
        out.append(I18n.t("\nCambios de estado (últimos 300, t desde el inicio)\n"));
        for (String event : transitions) out.append(event).append('\n');
        out.append(I18n.t("Poses válidas de cámara, máximo 4 Hz (últimas 720): t, xyz en metros, cuaternión xyzw\n"));
        for (String sample : samples) out.append(sample).append('\n');
        return out.toString();
    }

    private String poseText() {
        return format("%.4f %.4f %.4f / %.5f %.5f %.5f %.5f", pose[0], pose[1], pose[2], pose[3], pose[4], pose[5], pose[6]);
    }
    private String stamp(long time) { return format("%.3f s", (time - start) / 1e9); }
    private static String format(String pattern, Object... args) { return String.format(Locale.ROOT, pattern, args); }
    private static void append(ArrayDeque<String> lines, String line, int limit) {
        if (lines.size() == limit) lines.removeFirst();
        lines.addLast(line);
    }
}
