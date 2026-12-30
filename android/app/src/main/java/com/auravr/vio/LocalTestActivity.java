// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class LocalTestActivity extends Activity {
    private static final int CAMERA = 1, SAVE = 2;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TextView reading, feedback;
    private View start, zero, stop, save;
    private long requestedAt;
    private boolean stopping, exporting;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.local_tracking_test);
        I18n.translateLabels(findViewById(android.R.id.content));
        reading = findViewById(R.id.testReading);
        feedback = findViewById(R.id.testFeedback);
        start = findViewById(R.id.testStart);
        zero = findViewById(R.id.testZero);
        stop = findViewById(R.id.testStop);
        save = findViewById(R.id.testSave);
        if (state != null) requestedAt = state.getLong("requestedAt");
        start.setOnClickListener(v -> begin());
        zero.setOnClickListener(v -> {
            var data = TrackingService.localDiagnostic;
            feedback.setText(data != null && data.zero() ? I18n.t("Origen guardado. Desliza el móvil 30 cm.")
                : I18n.t("Espera a que vuelva una posición válida para poner a cero."));
        });
        stop.setOnClickListener(v -> finishTest());
        save.setOnClickListener(v -> {
            try {
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("text/plain").putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                    .putExtra(Intent.EXTRA_TITLE, "AuraVR-prueba-6DoF.txt"), SAVE);
            } catch (RuntimeException error) { feedback.setText(I18n.t("Android no pudo abrir el selector de archivos.")); }
        });
        findViewById(R.id.testBack).setOnClickListener(v -> finish());
    }

    private void begin() {
        if (TrackingService.trackingActive || TrackingService.calibrating) {
            feedback.setText(I18n.t("La cámara está en uso. Termina la otra sesión antes de empezar."));
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
            return;
        }
        try {
            startForegroundService(new Intent(this, TrackingService.class).setAction(TrackingService.ACTION_DIAGNOSE)
                .putExtra(TrackingService.EXTRA_AR, getIntent().getBooleanExtra(TrackingService.EXTRA_AR, false))
                .putExtra("camera", getIntent().getStringExtra("camera")).putExtra("fps", getIntent().getIntExtra("fps", 30)));
            requestedAt = SystemClock.uptimeMillis();
            feedback.setText("");
            update();
        } catch (RuntimeException error) { feedback.setText(I18n.t("No se pudo iniciar la prueba. ") + error.getMessage()); }
    }

    private void finishTest() {
        if (!stopping && (requestedAt != 0 || TrackingService.diagnosing)) {
            startService(new Intent(this, TrackingService.class).setAction(TrackingService.ACTION_FINISH_DIAGNOSIS));
            stopping = true;
            feedback.setText(I18n.t("Terminando la prueba…"));
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == CAMERA && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) begin();
        else if (request == CAMERA) feedback.setText(I18n.t("Permite el acceso a la cámara para medir la posición."));
    }

    private void update() {
        boolean active = TrackingService.diagnosing;
        if (active || SystemClock.uptimeMillis() - requestedAt > 2500) requestedAt = 0;
        boolean busy = active || requestedAt != 0;
        if (!busy && stopping) { stopping = false; feedback.setText(I18n.t("Prueba terminada.")); }
        var data = TrackingService.localDiagnostic;
        reading.setText(requestedAt != 0 ? I18n.t("Iniciando cámara y sensores…") :
            data != null ? data.summary() : active ? TrackingService.status : I18n.t("Lista para iniciar."));
        start.setEnabled(!busy && !exporting);
        stop.setEnabled(busy && !stopping);
        zero.setEnabled(active && !stopping && data != null && data.canZero());
        save.setEnabled(!busy && !exporting && data != null);
        if (busy) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    private final Runnable tick = new Runnable() {
        public void run() { update(); main.postDelayed(this, 250); }
    };
    @Override protected void onResume() { super.onResume(); main.post(tick); }
    @Override protected void onPause() { main.removeCallbacks(tick); super.onPause(); }
    @Override protected void onSaveInstanceState(Bundle out) {
        out.putLong("requestedAt", requestedAt);
        super.onSaveInstanceState(out);
    }
    @Override public void finish() { finishTest(); super.finish(); }

    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request != SAVE || result != RESULT_OK || intent == null || intent.getData() == null) return;
        Uri destination = intent.getData();
        var data = TrackingService.localDiagnostic;
        if (data == null) { feedback.setText(I18n.t("Android cerró la sesión. Inicia una prueba nueva.")); return; }
        exporting = true;
        update();
        new Thread(() -> {
            String resultText;
            try (OutputStream stream = getContentResolver().openOutputStream(destination, "wt")) {
                if (stream == null) throw new IOException();
                stream.write(data.report().getBytes(StandardCharsets.UTF_8));
                resultText = I18n.t("Informe guardado.");
            } catch (IOException | RuntimeException error) { resultText = I18n.t("No se pudo guardar el informe. Puedes reintentarlo."); }
            String message = resultText;
            main.post(() -> { exporting = false; if (!isDestroyed()) { feedback.setText(message); update(); } });
        }, "AuraVR-DiagnosticExport").start();
    }
}
