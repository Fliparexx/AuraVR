// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import com.google.ar.core.ArCoreApk;
import com.google.zxing.client.android.Intents;
import com.journeyapps.barcodescanner.ScanOptions;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

public final class MainActivity extends Activity {
    private static final String[] PROFILE = {"kalibr_imucam_chain.yaml", "kalibr_imu_chain.yaml"};
    private static final int CAMERA_PERMISSION = 110;
    private static final int CAPTURE_CAMERA_PERMISSION = 111;
    private static final int SAVE_CALIBRATION = 210;
    private static final int SCAN_PAIRING = 211;
    private static final int BACKGROUND = 0xff090e1a;
    private static final int SURFACE = 0xff141e33;
    private static final int INPUT = 0xff0b1324;
    private static final int BORDER = 0xff293a54;
    private static final int TEXT = 0xffeef4ff;
    private static final int MUTED = 0xffafbdd3;
    private static final int ACCENT = 0xff60eed6;
    private static final int ALERT = 0xffffb4a7;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView status;
    private TextView viewerFeedback;
    private TextView trackingFeedback;
    private EditText cameraId;
    private EditText port;
    private TextView portLabel;
    private TextView pairedServer;
    private Switch wireless;
    private VioConnection wifiConnection;
    private EditText fps;
    private Switch hands;
    private EditText[] mountFields;
    private TextView profileSummary;
    private TextView guideProfiles;
    private TextView guideFeedback;
    private Button calibrationToggle;
    private LinearLayout calibration;
    private String lastStatus;
    private AlertDialog captureDialog;
    private ImageView capturePreview;
    private TextView captureStatus;
    private TextView captureFeedback;
    private Button startCaptureButton;
    private Button finishCaptureButton;
    private Button saveCaptureButton;
    private Bitmap displayedPreview;
    private long captureStartRequestedAt;
    private boolean captureFinishRequested;
    private boolean exportingCapture;

    @Override public void onCreate(Bundle state) {
        setTheme(R.style.Theme_AuraVr);
        super.onCreate(state);
        SharedPreferences settings = getPreferences(MODE_PRIVATE);
        scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(BACKGROUND);
        LinearLayout form = column();
        form.setPadding(dp(20), dp(18), dp(20), dp(24));
        int formWidth = Math.min(getResources().getDisplayMetrics().widthPixels, dp(640));
        scroll.addView(form, new FrameLayout.LayoutParams(formWidth, FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.CENTER_HORIZONTAL));
        setContentView(scroll);
        header(form);
        viewerPanel = column();
        trackingPanel = column();
        append(form,viewerPanel,0);
        append(form,trackingPanel,0);
        addViewerCard(viewerPanel);
        String savedLink = settings.getString("wifiLink", "");
        if (!savedLink.isEmpty()) {
            try { wifiConnection = VioConnection.parse(savedLink); }
            catch (IllegalArgumentException ignored) { }
        }
        addConnectionCard(viewerPanel, settings);
        addTrackingCard(trackingPanel, settings, state);
        page(state != null && state.getBoolean("trackingPage"));
        installPending = state != null && state.getBoolean("installPending");
        pendingTest = state != null && state.getBoolean("pendingTest");
        useAr = installPending || "arcore".equals(settings.getString("engine",""));
        checkAr();
        if (state == null) acceptPairingIntent(getIntent());
        if (state != null && state.getBoolean("captureOpen")) showCalibrationCapture();
    }

    private LinearLayout viewerPanel, trackingPanel, profileTools, calibrationTools;
    private ScrollView scroll;
    private Button viewerTab, trackingTab, arButton, vinsButton, trackingButton;
    private TextView arHint, overview, disclosure;
    private boolean useAr, trackingPage, installPending, pendingTest;
    private ArCoreApk.Availability availability;

    private void icon(Button view, int res, int tint) {
        var drawable = getDrawable(res).mutate();
        drawable.setTint(tint);
        view.setCompoundDrawablePadding(dp(9));
        view.setCompoundDrawablesRelativeWithIntrinsicBounds(drawable, null, null, null);
    }

    private LinearLayout row(LinearLayout parent, int top) {
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        append(parent, line, top);
        return line;
    }

    private void equal(Button view) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        view.setLayoutParams(p);
    }

    private void highlight(Button view, boolean active) {
        view.setSelected(active);
        view.setTextColor(active ? TEXT : MUTED);
        view.setTypeface(Typeface.DEFAULT, active ? Typeface.BOLD : Typeface.NORMAL);
        view.setBackground(surface(active ? 0xff293956 : Color.TRANSPARENT, 13,
            active ? 0xff405877 : Color.TRANSPARENT));
    }

    private LinearLayout segments(LinearLayout parent, int top) {
        LinearLayout line = row(parent, top);
        line.setBackground(surface(INPUT, 16, BORDER));
        int inset = dp(4);
        line.setPadding(inset, inset, inset, inset);
        return line;
    }

    private void header(LinearLayout form) {
        LinearLayout bar = row(form, 0);
        TextView brand = label(bar, "AuraVR", 25, TEXT, true, 0);
        brand.setLetterSpacing(-.035f);
        brand.setLayoutParams(new LinearLayout.LayoutParams(-2,-2));
        TextView edition = label(bar, "2K", 13, ACCENT, true, 0);
        edition.setBackground(surface(0xff153742,8,Color.TRANSPARENT));
        edition.setPadding(dp(7),dp(4),dp(7),dp(4));
        var tag = new LinearLayout.LayoutParams(-2,-2);
        tag.leftMargin = dp(8);
        edition.setLayoutParams(tag);
        bar.addView(new View(this), new LinearLayout.LayoutParams(0,1,1));
        Button language = button(bar, I18n.languages.get(I18n.language()), false, 0, this::chooseLanguage);
        language.setContentDescription(I18n.t("Idioma") + " · " + language.getText());
        language.setLayoutParams(new LinearLayout.LayoutParams(-2,-2));
        language.setMaxWidth(dp(150));
        language.setTextSize(13);
        language.setBackground(surface(SURFACE,24,BORDER));
        icon(language, R.drawable.ic_globe, ACCENT);
        LinearLayout nav = segments(form, 16);
        viewerTab = button(nav, I18n.t("Visor"), false, 0, () -> page(false));
        trackingTab = button(nav, I18n.t("Seguimiento 6DoF"), false, 0, () -> page(true));
        equal(viewerTab); equal(trackingTab);
    }

    private void page(boolean tracking) {
        trackingPage = tracking;
        viewerPanel.setVisibility(tracking ? View.GONE : View.VISIBLE);
        trackingPanel.setVisibility(tracking ? View.VISIBLE : View.GONE);
        highlight(viewerTab, !tracking);
        highlight(trackingTab, tracking);
        icon(viewerTab, R.drawable.ic_vr, tracking ? MUTED : ACCENT);
        icon(trackingTab, R.drawable.ic_track, tracking ? ACCENT : MUTED);
        scroll.scrollTo(0,0);
    }

    private void addViewerCard(LinearLayout form) {
        LinearLayout hero = column();
        hero.setBackground(surface(SURFACE,22,Color.TRANSPARENT));
        hero.setClipToOutline(true);
        append(form, hero, 16);
        int artHeight = Math.max(130,Math.min(198,Math.round(getResources().getDisplayMetrics().widthPixels /
            getResources().getDisplayMetrics().density * .42f)));
        hero.addView(new VisorArt(this), new LinearLayout.LayoutParams(-1,dp(artHeight)));
        Button playButton = button(hero, I18n.t("Abrir visor"), true, 0, this::openViewer);
        playButton.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22ffffff),
            new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[]{0xff5552d7,0xff3770ce}),null));
        playButton.setTextColor(TEXT);
        playButton.setPadding(dp(20),dp(10),dp(20),dp(10));
        playButton.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        var arrow = getDrawable(R.drawable.ic_go).mutate();
        playButton.setCompoundDrawablesRelativeWithIntrinsicBounds(null,null,arrow,null);
        viewerFeedback = label(form, "", 14, ALERT, false, 8);
        viewerFeedback.setVisibility(View.GONE);
        viewerFeedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    }

    private void addConnectionCard(LinearLayout form, SharedPreferences settings) {
        LinearLayout connection = card(form, null);
        LinearLayout line = row(connection, 0);
        label(line,I18n.t("Conexión"),20,TEXT,true,0).setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        wireless = toggle(line, "Wi-Fi", settings.getBoolean("wireless", !settings.contains("port")), 0);
        wireless.setLayoutParams(new LinearLayout.LayoutParams(-2,-2));
        wireless.setContentDescription(I18n.t("Usar Wi‑Fi"));
        pairedServer = label(connection, "", 14, MUTED, false, 1);
        Button scanButton = button(connection, I18n.t("Escanear QR de la PC"), true, 16, this::scanPairing);
        icon(scanButton,R.drawable.ic_scan,INPUT);
        Button paste = button(connection, I18n.t("Pegar enlace de conexión Wi‑Fi"), false, 9, this::pastePairing);
        icon(paste,R.drawable.ic_link,ACCENT);
        Button browser = button(connection, I18n.t("Abrir en el navegador"), false, 7, () -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(selectedConnection().viewerUrl()))); }
            catch (RuntimeException error) { showFeedback(viewerFeedback, error.getMessage()); }
        });
        icon(browser, R.drawable.ic_external, MUTED);
        browser.setTextColor(MUTED);
        browser.setBackground(surface(SURFACE,12,Color.TRANSPARENT));
        portLabel = label(connection, I18n.t("Puerto HTTP reenviado por USB"), 13, MUTED, false, 12);
        port = input(connection, settings.getString("port", "8080"));
        port.setId(R.id.auravr_usb_port);
        portLabel.setLabelFor(port.getId());
        port.setInputType(InputType.TYPE_CLASS_NUMBER);
        wireless.setOnCheckedChangeListener((view, checked) -> {
            settings.edit().putBoolean("wireless", checked).apply();
            viewerFeedback.setVisibility(View.GONE);
            updateNetworkFields();
        });
        updateNetworkFields();
        LinearLayout quick = card(form, null);
        LinearLayout title = row(quick,0);
        label(title,I18n.t("Seguimiento 6DoF"),17,TEXT,true,0).setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        ImageView go = new ImageView(this);
        go.setImageResource(R.drawable.ic_go);
        go.setColorFilter(ACCENT);
        title.addView(go);
        overview = label(quick,"",13,MUTED,false,6);
        quick.setOnClickListener(v -> page(true));
        quick.setFocusable(true);
    }

    private void addTrackingCard(LinearLayout form, SharedPreferences settings, Bundle state) {
        LinearLayout tracking = card(form, I18n.t("Seguimiento 6DoF"));
        LinearLayout modes = segments(tracking, 14);
        arButton = button(modes, "ARCore", false, 0, () -> {
            if (availability == null || !availability.isSupported()) { checkAr(); return; }
            setEngine(true);
        });
        vinsButton = button(modes, "OpenVINS", false, 0, () -> setEngine(false));
        equal(arButton); equal(vinsButton);
        arHint = label(tracking,"",14,MUTED,false,12);
        disclosure = label(tracking,I18n.t("Google Play Services para RA recopila y procesa datos para ofrecer ARCore. Más información"),12,ACCENT,false,8);
        disclosure.setOnClickListener(v -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://support.google.com/ar?p=how-google-play-services-for-ar-handles-your-data"))); }
            catch (RuntimeException ignored) { }
        });
        status = label(tracking, "", 14, MUTED, false, 12);
        status.setBackground(surface(INPUT, 12, BORDER));
        status.setPadding(dp(12), dp(12), dp(12), dp(12));
        trackingFeedback = label(tracking, "", 13, ALERT, false, 8);
        trackingFeedback.setVisibility(View.GONE);
        trackingFeedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        hands = toggle(tracking, I18n.t("Compartir cámara con los mandos"), settings.getBoolean("hands", false), 8);
        hands.setId(R.id.auravr_share_hands);
        hands.setOnCheckedChangeListener((v,b) -> settings.edit().putBoolean("hands", b).apply());
        trackingButton = button(tracking, I18n.t("Iniciar seguimiento"), true, 10, () -> {
            if (TrackingService.trackingActive) {
                stopService(new Intent(this, TrackingService.class));
            } else start();
        });
        button(tracking, I18n.t("Probar seguimiento en este teléfono"), false, 9, this::openLocalTest);
        button(tracking, I18n.t("Abrir visor"), false, 9, () -> { page(false); openViewer(); });
        LinearLayout tools = card(form, null);
        profileTools = column();
        append(tools,profileTools,0);
        button(profileTools, I18n.t(getString(R.string.imu_guide_title)), false, 0, this::showImuGuide);
        button(profileTools, I18n.t("Grabar calibración de cámara"), false, 8, this::showCalibrationCapture);
        calibrationToggle = button(tools, "", false, 8, () -> setCalibrationOpen(calibration.getVisibility() != View.VISIBLE));
        calibration = column();
        append(tools, calibration, 8);
        calibrationTools = column();
        append(calibration, calibrationTools, 0);
        profileSummary = label(calibrationTools, "", 13, MUTED, false, 0);
        button(calibrationTools, I18n.t(getString(R.string.imu_import_camera)), false, 8, () -> importFile(0));
        button(calibrationTools, I18n.t(getString(R.string.imu_import_sensor)), false, 6, () -> importFile(1));

        cameraId = field(calibrationTools, I18n.t("ID de la cámara trasera calibrada"), settings.getString("camera", "0"),
            InputType.TYPE_CLASS_TEXT, R.id.auravr_camera_id);
        fps = field(calibrationTools, I18n.t("FPS de cámara (15–60)"), settings.getString("fps", "30"),
            InputType.TYPE_CLASS_NUMBER, R.id.auravr_camera_fps);
        label(calibration, I18n.t("Montaje del teléfono en el visor"), 15, TEXT, true, 15);
        final String[] names = {I18n.t("X hacia la derecha (cm)"), I18n.t("Y hacia arriba (cm)"), I18n.t("Z hacia tus ojos (cm)"),
                                I18n.t("Giro horizontal (°)"), I18n.t("Inclinación vertical (°)"), I18n.t("Rotación de pantalla (°)")};
        final int[] ids = {R.id.auravr_mount_x, R.id.auravr_mount_y, R.id.auravr_mount_z,
                           R.id.auravr_mount_heading, R.id.auravr_mount_pitch, R.id.auravr_mount_roll};
        mountFields = new EditText[names.length];
        for (int index = 0; index < names.length; index++)
            mountFields[index] = field(calibration, names[index], settings.getString("mount" + index, index < 3 ? "" : "0"),
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED, ids[index]);
        button(calibration, I18n.t("Diagnóstico de cámaras"), false, 12, this::reportCameras);
        updateCalibrationSummary();
        setCalibrationOpen(state != null && state.getBoolean("calibrationOpen"));
    }

    private void checkAr() {
        availability = null;
        refreshEngine();
        try {
            ArCoreApk.getInstance().checkAvailabilityAsync(this, result -> handler.post(() -> {
                if (isDestroyed() || isFinishing()) return;
                availability = result;
                String choice = getPreferences(MODE_PRIVATE).getString("engine", "");
                if (!TrackingService.trackingActive && !installPending && captureDialog == null)
                    useAr = TrackerPreference.chooseAr(result.isSupported(), hasProfile(0) && hasProfile(1), choice);
                refreshEngine();
            }));
        } catch (RuntimeException | LinkageError e) {
            availability = ArCoreApk.Availability.UNKNOWN_ERROR;
            refreshEngine();
        }
    }

    private void setEngine(boolean selected) {
        if (TrackingService.trackingActive || TrackingService.calibrating) return;
        useAr = selected;
        getPreferences(MODE_PRIVATE).edit().putString("engine", useAr ? "arcore" : "openvins").apply();
        trackingFeedback.setVisibility(View.GONE);
        setCalibrationOpen(false);
        refreshEngine();
    }

    private void refreshEngine() {
        boolean busy = TrackingService.trackingActive || TrackingService.calibrating;
        if (TrackingService.trackingActive) useAr = TrackingService.usingArCore;
        boolean ready = availability != null && availability.isSupported();
        boolean incompatible = availability == ArCoreApk.Availability.UNSUPPORTED_DEVICE_NOT_CAPABLE;
        arButton.setEnabled(!busy && !incompatible && availability != null);
        arButton.setAlpha(ready ? 1f : .58f);
        vinsButton.setEnabled(!busy);
        highlight(arButton,useAr);
        highlight(vinsButton,!useAr);
        arHint.setText(availability == null ? I18n.t("Comprobando ARCore…") :
            incompatible ? I18n.t("Este teléfono no admite ARCore. Puedes usar OpenVINS.") :
            !ready ? I18n.t("No se pudo verificar la compatibilidad. Toca ARCore para reintentar.") :
            useAr ? I18n.t("Usa la cámara del teléfono sin webcam ni archivos de calibración.") :
            I18n.t("OpenVINS necesita los dos archivos de calibración."));
        disclosure.setVisibility(useAr ? View.VISIBLE : View.GONE);
        profileTools.setVisibility(useAr ? View.GONE : View.VISIBLE);
        calibrationTools.setVisibility(useAr ? View.GONE : View.VISIBLE);
        hands.setEnabled(!busy);
        setCalibrationOpen(calibration.getVisibility() == View.VISIBLE);
        boolean running = TrackingService.trackingActive;
        trackingButton.setText(I18n.t(running ? "Detener seguimiento" : "Iniciar seguimiento"));
        icon(trackingButton, running ? R.drawable.ic_stop : R.drawable.ic_play, INPUT);
        trackingButton.setEnabled(!TrackingService.calibrating);
        updateOverview();
    }

    private void updateOverview() {
        overview.setText((useAr ? "ARCore" : "OpenVINS") + "   ·   " + I18n.t(TrackingService.status).split("\n")[0]);
    }

    private boolean prepareAr(boolean test, boolean first) {
        if (!useAr) return true;
        try {
            if (ArCoreApk.getInstance().requestInstall(this, first) ==
                ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
                installPending = true;
                pendingTest = test;
                return false;
            }
            return true;
        } catch (Exception | LinkageError error) {
            showFeedback(trackingFeedback, I18n.t("Instala o actualiza Google Play Services para RA."));
            return false;
        }
    }

    @Override public void onBackPressed() {
        if (trackingPage) page(false);
        else super.onBackPressed();
    }

    private void chooseLanguage() {
        String[] codes = I18n.languages.keySet().toArray(new String[0]);
        String[] names = I18n.languages.values().toArray(new String[0]);
        new AlertDialog.Builder(this).setTitle(I18n.t("Idioma"))
            .setSingleChoiceItems(names, java.util.Arrays.asList(codes).indexOf(I18n.language()), (dialog, index) -> {
                dialog.dismiss();
                if (I18n.select(this, codes[index])) recreate();
            }).show();
    }

    private void openViewer() {
        try {
            String link = selectedConnection().viewerUrl();
            startActivity(new Intent(this, ViewerActivity.class).putExtra(ViewerActivity.EXTRA_VIEWER_LINK, link));
            viewerFeedback.setVisibility(View.GONE);
        } catch (android.content.ActivityNotFoundException missing) {
            showFeedback(viewerFeedback, I18n.t("No se pudo abrir el visor."));
        } catch (RuntimeException error) {
            showFeedback(viewerFeedback, error.getMessage());
        }
    }

    private void openLocalTest() {
        if (TrackingService.calibrating || (TrackingService.trackingActive && !TrackingService.diagnosing)) {
            showFeedback(trackingFeedback, I18n.t("Detén el seguimiento o termina la grabación antes de iniciar la prueba."));
            return;
        }
        if (!useAr && (!hasProfile(0) || !hasProfile(1))) {
            setCalibrationOpen(true);
            showFeedback(trackingFeedback, I18n.t("Importa tus dos archivos de calibración antes de probar el seguimiento."));
            return;
        }
        try {
            int rate = useAr ? 30 : readInt(fps, 15, 60);
            String camera = useAr ? "0" : cameraId.getText().toString().trim();
            if (camera.isEmpty()) throw new IllegalArgumentException();
            trackingFeedback.setVisibility(View.GONE);
            if (!prepareAr(true,true)) return;
            startActivity(new Intent(this, LocalTestActivity.class).putExtra(TrackingService.EXTRA_AR,useAr).putExtra("camera", camera).putExtra("fps", rate));
        } catch (IllegalArgumentException invalid) {
            setCalibrationOpen(true);
            showFeedback(trackingFeedback, I18n.t("Revisa el ID de cámara y los FPS (15–60)."));
        }
    }

    private void setCalibrationOpen(boolean open) {
        calibration.setVisibility(open ? View.VISIBLE : View.GONE);
        calibrationToggle.setText(useAr ? (open ? "−  " : "+  ") + I18n.t("Montaje del teléfono en el visor") : open ? I18n.t("Ocultar calibración y cámara") : I18n.t("Calibración y cámara"));
    }

    private void updateCalibrationSummary() {
        String summary = (hasProfile(0) ? I18n.t("Cámara–IMU importada") : I18n.t("Falta calibración cámara–IMU")) + "\n" +
            (hasProfile(1) ? I18n.t("IMU importada") : I18n.t("Falta calibración IMU"));
        profileSummary.setText(summary);
        if (guideProfiles != null) guideProfiles.setText(summary);
    }

    private boolean hasProfile(int index) {
        return new File(getFilesDir(), PROFILE[index]).isFile();
    }

    private void showImuGuide() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout content = column();
        content.setPadding(dp(24), dp(12), dp(24), dp(16));
        scroll.addView(content);
        label(content, I18n.t(getString(R.string.imu_guide_intro)), 15, TEXT, false, 0);
        guideSection(content, R.string.imu_guide_files_title, R.string.imu_guide_files);
        guideSection(content, R.string.imu_guide_missing_title, R.string.imu_guide_missing);
        button(content, I18n.t(getString(R.string.imu_guide_details)), false, 8, () -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://docs.openvins.com/gs-calibration.html")));
            } catch (android.content.ActivityNotFoundException error) {
                Toast.makeText(this, I18n.t("Abre la documentación de OpenVINS desde un navegador."), Toast.LENGTH_LONG).show();
            }
        });
        guideSection(content, R.string.imu_guide_import_title, R.string.imu_guide_import);
        guideProfiles = label(content, "", 14, ACCENT, true, 8);
        guideProfiles.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        updateCalibrationSummary();
        button(content, I18n.t(getString(R.string.imu_import_camera)), false, 8, () -> importFile(0));
        button(content, I18n.t(getString(R.string.imu_import_sensor)), false, 6, () -> importFile(1));
        guideFeedback = label(content, "", 14, ALERT, false, 8);
        guideFeedback.setVisibility(View.GONE);
        guideFeedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        guideSection(content, R.string.imu_guide_mount_title, R.string.imu_guide_mount);
        button(content, I18n.t(getString(R.string.imu_guide_diagnostics)), false, 8, this::reportCameras);
        guideSection(content, R.string.imu_guide_start_title, R.string.imu_guide_start);
        label(content, I18n.t(getString(R.string.imu_guide_problem)), 14, MUTED, false, 12);
        new AlertDialog.Builder(this).setTitle(I18n.t(getString(R.string.imu_guide_title))).setView(scroll)
            .setPositiveButton(I18n.t("Volver"), null).setOnDismissListener(dialog -> {
                guideProfiles = null;
                guideFeedback = null;
            }).show();
    }

    private void guideSection(LinearLayout content, int title, int explanation) {
        label(content, I18n.t(getString(title)), 16, TEXT, true, 16).setAccessibilityHeading(true);
        label(content, I18n.t(getString(explanation)), 15, MUTED, false, 4);
    }

    private void showCalibrationCapture() {
        if (captureDialog != null) return;
        ScrollView scroll = new ScrollView(this);
        LinearLayout content = column();
        content.setPadding(dp(20), dp(8), dp(20), dp(12));
        scroll.addView(content);
        label(content, I18n.t("Muestra el patrón de calibración con el zoom fijo. Mide de borde a borde un cuadrado negro y anota su ancho."), 14, TEXT, false, 0);
        label(content, I18n.t("Durante la grabación, gira e inclina el teléfono y cambia la distancia despacio. Mantén el patrón dentro de la vista previa."), 14, MUTED, false, 8);

        capturePreview = new ImageView(this);
        capturePreview.setContentDescription(I18n.t("Vista previa del patrón"));
        capturePreview.setScaleType(ImageView.ScaleType.FIT_CENTER);
        capturePreview.setBackground(surface(INPUT, 10, BORDER));
        LinearLayout.LayoutParams previewSize = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(160));
        previewSize.topMargin = dp(12);
        content.addView(capturePreview, previewSize);
        captureStatus = label(content, "", 14, MUTED, false, 10);
        captureFeedback = label(content, "", 13, ALERT, false, 6);
        captureFeedback.setVisibility(View.GONE);
        captureFeedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

        startCaptureButton = button(content, I18n.t("Iniciar grabación"), true, 10, this::startCalibrationCapture);
        finishCaptureButton = button(content, I18n.t("Terminar grabación"), true, 10, this::finishCalibrationCapture);
        saveCaptureButton = button(content, I18n.t("Guardar ZIP"), false, 6, this::chooseCalibrationDestination);
        captureDialog = new AlertDialog.Builder(this).setTitle(I18n.t("Calibración cámara–IMU")).setView(scroll)
            .setPositiveButton(I18n.t("Cerrar"), null).create();
        captureDialog.setOnDismissListener(dialog -> {
            captureDialog = null;
            capturePreview = null;
            displayedPreview = null;
        });
        captureDialog.show();
        captureDialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        refreshCalibrationCapture(TrackingService.status);
    }

    private void startCalibrationCapture() {
        captureFeedback.setVisibility(View.GONE);
        if (TrackingService.trackingActive) {
            showFeedback(captureFeedback, I18n.t("Detén el seguimiento 6DoF antes de abrir la cámara para calibrar."));
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(Build.VERSION.SDK_INT >= 33
                ? new String[] {Manifest.permission.CAMERA, Manifest.permission.POST_NOTIFICATIONS}
                : new String[] {Manifest.permission.CAMERA}, CAPTURE_CAMERA_PERMISSION);
            return;
        }
        try {
            int rate = readInt(fps, 15, 60);
            String camera = cameraId.getText().toString().trim();
            if (camera.isEmpty()) throw new IllegalArgumentException(I18n.t("Indica el ID de la cámara en Calibración y cámara."));
            startForegroundService(new Intent(this, TrackingService.class).setAction(TrackingService.ACTION_CALIBRATE)
                .putExtra("camera", camera).putExtra("fps", rate));
            captureStartRequestedAt = SystemClock.uptimeMillis();
            captureFinishRequested = false;
            refreshCalibrationCapture(TrackingService.status);
        } catch (NumberFormatException error) {
            showFeedback(captureFeedback, I18n.t("Indica los FPS de cámara en Calibración y cámara."));
        } catch (RuntimeException error) {
            showFeedback(captureFeedback, error.getMessage());
        }
    }

    private void finishCalibrationCapture() {
        if (!TrackingService.calibrating) return;
        try {
            startService(new Intent(this, TrackingService.class).setAction(TrackingService.ACTION_FINISH_CALIBRATION));
            captureFinishRequested = true;
            refreshCalibrationCapture(TrackingService.status);
        } catch (RuntimeException error) {
            showFeedback(captureFeedback, error.getMessage());
        }
    }

    private void refreshCalibrationCapture(String message) {
        boolean recording = TrackingService.calibrating;
        int keepScreenOn = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        if (((getWindow().getAttributes().flags & keepScreenOn) != 0) != recording) {
            if (recording) getWindow().addFlags(keepScreenOn);
            else getWindow().clearFlags(keepScreenOn);
        }
        if (captureDialog == null) return;
        boolean starting = !recording && captureStartRequestedAt != 0 && SystemClock.uptimeMillis() - captureStartRequestedAt < 1500;
        if (recording) captureStartRequestedAt = 0;
        else if (!starting) captureFinishRequested = false;
        boolean lastCaptureSaved = TrackingService.calibrationArchive(this).isFile();
        String displayStatus = starting ? I18n.t("Abriendo la cámara…") : message;
        if (TrackingService.trackingActive) displayStatus = I18n.t("Detén el seguimiento 6DoF para grabar.");
        if (!TextUtils.equals(captureStatus.getText(), displayStatus)) captureStatus.setText(displayStatus);
        startCaptureButton.setVisibility(recording ? View.GONE : View.VISIBLE);
        startCaptureButton.setEnabled(!starting && !exportingCapture);
        finishCaptureButton.setVisibility(recording ? View.VISIBLE : View.GONE);
        finishCaptureButton.setEnabled(!captureFinishRequested);
        boolean canSave = !recording && !starting && lastCaptureSaved && !exportingCapture;
        saveCaptureButton.setEnabled(canSave);
        saveCaptureButton.setAlpha(canSave ? 1f : 0.55f);
        saveCaptureButton.setText(exportingCapture ? I18n.t("Guardando…") : I18n.t("Guardar ZIP"));
        Bitmap latest = TrackingService.calibrationPreview;
        if (latest != displayedPreview) {
            capturePreview.setImageBitmap(latest);
            displayedPreview = latest;
        }
    }

    private void chooseCalibrationDestination() {
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/zip")
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .putExtra(Intent.EXTRA_TITLE, "AuraVR-calibracion.zip"), SAVE_CALIBRATION);
        } catch (RuntimeException error) {
            showFeedback(captureFeedback, error.getMessage());
        }
    }

    private void exportCalibration(Uri destination) {
        File source = TrackingService.calibrationArchive(this);
        if (!source.isFile()) {
            Toast.makeText(this, I18n.t("No hay una grabación completa para guardar."), Toast.LENGTH_LONG).show();
            return;
        }
        exportingCapture = true;
        refreshCalibrationCapture(TrackingService.status);
        Context context = getApplicationContext();
        new Thread(() -> {
            String result;
            try (OutputStream output = context.getContentResolver().openOutputStream(destination, "w")) {
                if (output == null) throw new IOException(I18n.t("No se pudo abrir el destino."));
                Files.copy(source.toPath(), output);
                result = I18n.t("ZIP guardado.");
            } catch (IOException | RuntimeException error) {
                try { DocumentsContract.deleteDocument(context.getContentResolver(), destination); }
                catch (IOException | RuntimeException ignored) { }
                result = I18n.t("No se pudo guardar el ZIP. Puedes volver a intentarlo.");
            }
            String feedback = result;
            handler.post(() -> {
                exportingCapture = false;
                if (!isDestroyed()) refreshCalibrationCapture(TrackingService.status);
                Toast.makeText(context, feedback, Toast.LENGTH_LONG).show();
            });
        }, "AuravrCalibrationExport").start();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("trackingPage", trackingPage);
        state.putBoolean("installPending", installPending);
        state.putBoolean("pendingTest", pendingTest);
        state.putBoolean("calibrationOpen", calibration.getVisibility() == View.VISIBLE);
        state.putBoolean("captureOpen", captureDialog != null);
        super.onSaveInstanceState(state);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        acceptPairingIntent(intent);
    }

    private void acceptPairingIntent(Intent intent) {
        if (intent != null && Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            try { pair(intent.getDataString()); openViewer(); }
            catch (IllegalArgumentException error) { showFeedback(viewerFeedback, error.getMessage()); }
        }
    }

    private void scanPairing() {
        if (TrackingService.calibrating || TrackingService.trackingActive) {
            showFeedback(viewerFeedback, I18n.t("La cámara está en uso. Termina la grabación o detén el seguimiento para escanear. También puedes pegar el enlace de la PC."));
            return;
        }
        ScanOptions scan = new ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt(I18n.t("Apunta la cámara al QR de AuraVR en la PC")).setBeepEnabled(false)
            .setOrientationLocked(false).setBarcodeImageEnabled(false);
        startActivityForResult(scan.createScanIntent(this), SCAN_PAIRING);
    }

    private void pastePairing() {
        LinearLayout body = column();
        body.setPadding(dp(20), dp(10), dp(20), 0);
        EditText input = input(body, "");
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setHint(I18n.t("Enlace del QR de AuraVR"));
        ClipboardManager clipboard = getSystemService(ClipboardManager.class);
        ClipData clip = clipboard == null ? null : clipboard.getPrimaryClip();
        if (clip != null && clip.getItemCount() > 0) {
            CharSequence text = clip.getItemAt(0).getText();
            if (text != null && (text.toString().startsWith("https://") || text.toString().startsWith("auravr://")))
                input.setText(text);
        }
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(I18n.t("Vincular con la PC")).setView(body)
            .setNegativeButton(I18n.t("Cancelar"), null).setPositiveButton(I18n.t("Guardar enlace"), null).create();
        dialog.setOnShowListener(view -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            try { pair(input.getText().toString()); dialog.dismiss(); }
            catch (IllegalArgumentException error) { input.setError(error.getMessage()); }
        }));
        dialog.show();
    }

    private void pair(String link) {
        VioConnection paired = VioConnection.parse(link);
        var saved = getPreferences(MODE_PRIVATE).edit().putBoolean("wireless", paired.wireless());
        if (paired.wireless()) {
            wifiConnection = paired;
            saved.putString("wifiLink", paired.viewerUrl());
        } else {
            String usbPort = Integer.toString(Uri.parse(paired.server()).getPort());
            port.setText(usbPort);
            saved.putString("port", usbPort);
        }
        saved.apply();
        wireless.setChecked(paired.wireless());
        viewerFeedback.setVisibility(View.GONE);
        updateNetworkFields();
    }

    private void updateNetworkFields() {
        boolean wifi = wireless.isChecked();
        portLabel.setVisibility(wifi ? View.GONE : View.VISIBLE);
        port.setVisibility(portLabel.getVisibility());
        pairedServer.setText(wifi ? (wifiConnection == null ? I18n.t("Escanea el QR de AuraVR en la PC para vincular el visor.")
            : I18n.t("PC enlazada: ") + wifiConnection.server()) : I18n.t("USB mediante ADB."));
    }

    private VioConnection selectedConnection() {
        if (!wireless.isChecked()) {
            try { return VioConnection.usb(readInt(port, 1, 65535)); }
            catch (IllegalArgumentException error) { throw new IllegalArgumentException(I18n.t("Introduce un puerto USB entre 1 y 65535.")); }
        }
        if (wifiConnection == null) throw new IllegalArgumentException(I18n.t("Vincula este teléfono con el QR de AuraVR en la PC."));
        return wifiConnection;
    }

    @Override protected void onResume() {
        super.onResume();
        handler.post(refresh);
        if (installPending) {
            installPending = false;
            if (prepareAr(pendingTest,false)) {
                if (pendingTest) openLocalTest();
                else start();
            }
        }
    }

    @Override protected void onPause() {
        handler.removeCallbacks(refresh);
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (captureDialog != null) captureDialog.dismiss();
        super.onDestroy();
    }

    private boolean wasBusy;
    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            String message = I18n.t(TrackingService.status);
            if (!message.equals(lastStatus)) {
                status.setText(message);
                status.setTextColor(message.startsWith(I18n.t("6DoF activo")) ? ACCENT : MUTED);
                lastStatus = message;
                updateOverview();
            }
            boolean busy = TrackingService.trackingActive || TrackingService.calibrating;
            if (wasBusy != busy) { wasBusy = busy; refreshEngine(); }
            refreshCalibrationCapture(message);
            handler.postDelayed(this, 350);
        }
    };

    private void start() {
        trackingFeedback.setVisibility(View.GONE);
        if (TrackingService.calibrating) {
            showFeedback(trackingFeedback, I18n.t("Termina la grabación de calibración para iniciar el seguimiento."));
            return;
        }
        if (!useAr && (!hasProfile(0) || !hasProfile(1))) {
            setCalibrationOpen(true);
            showImuGuide();
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(Build.VERSION.SDK_INT >= 33
                ? new String[] {Manifest.permission.CAMERA, Manifest.permission.POST_NOTIFICATIONS}
                : new String[] {Manifest.permission.CAMERA}, CAMERA_PERMISSION);
            return;
        }
        try {
            VioConnection connection = selectedConnection();
            if (!prepareAr(false,true)) return;
            int frameRate = useAr ? 30 : readInt(fps, 15, 60);
            String camera = useAr ? "0" : cameraId.getText().toString().trim();
            if (camera.isEmpty()) throw new IllegalArgumentException(I18n.t("Indica el ID calibrado."));
            float[] raw = new float[mountFields.length];
            for (int index = 0; index < raw.length; index++) {
                if (useAr && mountFields[index].getText().toString().trim().isEmpty()) continue;
                raw[index] = Float.parseFloat(mountFields[index].getText().toString().replace(',', '.'));
                if (!Float.isFinite(raw[index]) || Math.abs(raw[index]) > (index < 3 ? 35 : 180))
                    throw new IllegalArgumentException(I18n.t("Revisa las medidas del montaje."));
            }
            if (Math.sqrt(raw[0]*raw[0]+raw[1]*raw[1]+raw[2]*raw[2]) > 35)
                throw new IllegalArgumentException(I18n.t("Mide la distancia hasta los ojos en centímetros."));
            SharedPreferences.Editor saved = getPreferences(MODE_PRIVATE).edit().putBoolean("hands", hands.isChecked());
            if (!useAr) saved.putString("camera", camera).putString("fps", Integer.toString(frameRate));
            if (!connection.wireless()) saved.putString("port", port.getText().toString());
            for (int index = 0; index < raw.length; index++)
                if (!mountFields[index].getText().toString().trim().isEmpty()) saved.putString("mount" + index, Float.toString(raw[index]));
            saved.apply();
            startForegroundService(new Intent(this, TrackingService.class).putExtra("port", connection.wireless() ? 8080 : readInt(port, 1, 65535))
                .putExtra("camera", camera)
                .putExtra(TrackingService.EXTRA_AR, useAr)
                .putExtra("wifi", connection.wireless() ? connection.viewerUrl() : null)
                .putExtra("fps", frameRate).putExtra("hands", hands.isChecked())
                .putExtra("mount", VioPackets.mount(raw[0], raw[1], raw[2], raw[3], raw[4], raw[5])));
        } catch (NumberFormatException error) {
            setCalibrationOpen(true);
            showFeedback(trackingFeedback, I18n.t("Revisa los FPS y completa las medidas de la cámara a los ojos."));
        } catch (RuntimeException error) {
            showFeedback(trackingFeedback, error.getMessage());
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == CAMERA_PERMISSION) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) start();
            else showFeedback(trackingFeedback, I18n.t("Permite el acceso a la cámara para medir la posición."));
        }
        if (request == CAPTURE_CAMERA_PERMISSION && captureDialog != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) startCalibrationCapture();
            else showFeedback(captureFeedback, I18n.t("Permite el acceso a la cámara para hacer la grabación."));
        }
    }

    private void importFile(int index) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(intent, 200 + index);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == SCAN_PAIRING) {
            if (result == RESULT_OK && data != null) {
                try { pair(data.getStringExtra(Intents.Scan.RESULT)); openViewer(); }
                catch (IllegalArgumentException error) { showFeedback(viewerFeedback, error.getMessage()); }
            } else if (data != null && data.getBooleanExtra(Intents.Scan.MISSING_CAMERA_PERMISSION, false)) {
                showFeedback(viewerFeedback, I18n.t("Permite la cámara para escanear el QR o pega el enlace de conexión."));
            }
            return;
        }
        if (request == SAVE_CALIBRATION) {
            if (result == RESULT_OK && data != null && data.getData() != null) exportCalibration(data.getData());
            return;
        }
        if (request < 200 || request >= 200 + PROFILE.length || result != RESULT_OK || data == null || data.getData() == null) return;
        String name = PROFILE[request - 200];
        try (InputStream input = getContentResolver().openInputStream(data.getData());
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            if (input == null) throw new IOException(I18n.t("No se pudo leer el archivo."));
            byte[] block = new byte[4096];
            for (int count; (count = input.read(block)) != -1 && buffer.size() <= 128_000;) buffer.write(block, 0, count);
            if (buffer.size() > 128_000 || buffer.size() < 32) throw new IOException(I18n.t("Archivo de calibración no válido."));
            String yaml = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
            if (yaml.startsWith("\uFEFF")) yaml = yaml.substring(1);
            yaml = yaml.replaceFirst("^\\s*%YAML[^\\r\\n]*[\\r\\n]+", "");
            Files.write(new File(getFilesDir(), name).toPath(), ("%YAML:1.0\n" + yaml).getBytes(StandardCharsets.UTF_8));
            trackingFeedback.setVisibility(View.GONE);
            if (guideFeedback != null) guideFeedback.setVisibility(View.GONE);
            updateCalibrationSummary();
        } catch (IOException error) {
            showFeedback(guideFeedback == null ? trackingFeedback : guideFeedback, error.getMessage());
        }
    }

    private void reportCameras() {
        CameraManager manager = (CameraManager)getSystemService(Context.CAMERA_SERVICE);
        StringBuilder result = new StringBuilder();
        try {
            for (String id : manager.getCameraIdList()) {
                CameraCharacteristics camera = manager.getCameraCharacteristics(id);
                if (!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(camera.get(CameraCharacteristics.LENS_FACING))) continue;
                result.append(I18n.t("Cámara ")).append(id)
                    .append(I18n.t(" · reloj ")).append(camera.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE))
                    .append(I18n.t(" · referencia ")).append(camera.get(CameraCharacteristics.LENS_POSE_REFERENCE))
                    .append(I18n.t(" · intrínsecos ")).append(java.util.Arrays.toString(camera.get(CameraCharacteristics.LENS_INTRINSIC_CALIBRATION)))
                    .append(I18n.t(" · distorsión ")).append(java.util.Arrays.toString(camera.get(CameraCharacteristics.LENS_DISTORTION)))
                    .append(I18n.t(" · rotación ")).append(java.util.Arrays.toString(camera.get(CameraCharacteristics.LENS_POSE_ROTATION)))
                    .append(I18n.t(" · traslación ")).append(java.util.Arrays.toString(camera.get(CameraCharacteristics.LENS_POSE_TRANSLATION)))
                    .append('\n');
            }
        } catch (Exception error) {
            result.append("Camera2: ").append(error.getMessage());
        }
        ScrollView scroll = new ScrollView(this);
        TextView details = new TextView(this);
        details.setText(result.length() == 0 ? I18n.t("No se encontró una cámara trasera.") : result.toString());
        details.setTextColor(TEXT);
        details.setTextSize(14);
        details.setTextIsSelectable(true);
        details.setPadding(dp(20), dp(10), dp(20), dp(10));
        scroll.addView(details);
        new AlertDialog.Builder(this).setTitle(I18n.t("Diagnóstico de cámaras")).setView(scroll)
            .setPositiveButton(I18n.t("Cerrar"), null).show();
    }

    private static int readInt(EditText field, int low, int high) {
        int value = Integer.parseInt(field.getText().toString());
        if (value < low || value > high) throw new IllegalArgumentException(I18n.t("Valor fuera del intervalo: ") + low + "–" + high);
        return value;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private void append(LinearLayout parent, View child, int marginTop) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(marginTop);
        parent.addView(child, params);
    }

    private GradientDrawable surface(int color, int radius, int border) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radius));
        if (border != Color.TRANSPARENT) background.setStroke(dp(1), border);
        return background;
    }

    private LinearLayout card(LinearLayout parent, String title) {
        LinearLayout panel = column();
        panel.setBackground(surface(SURFACE, 20, BORDER));
        panel.setPadding(dp(17), dp(16), dp(17), dp(16));
        append(parent, panel, 12);
        if (title == null) return panel;
        TextView heading = label(panel, title, 20, TEXT, true, 0);
        heading.setAccessibilityHeading(true);
        return panel;
    }

    private TextView label(LinearLayout form, String text, int size, int color, boolean bold, int marginTop) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(size);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        append(form, view, marginTop);
        return view;
    }

    private EditText field(LinearLayout form, String title, String value, int inputType, int id) {
        TextView label = label(form, title, 13, MUTED, false, 12);
        EditText field = input(form, value);
        field.setInputType(inputType);
        field.setId(id);
        label.setLabelFor(id);
        return field;
    }

    private EditText input(LinearLayout form, String value) {
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setTextColor(TEXT);
        field.setHintTextColor(MUTED);
        field.setTextSize(16);
        field.setMinHeight(dp(46));
        field.setBackground(surface(INPUT, 10, BORDER));
        field.setPadding(dp(12), dp(7), dp(12), dp(7));
        field.setText(value);
        append(form, field, 4);
        return field;
    }

    private Switch toggle(LinearLayout form, String title, boolean checked, int marginTop) {
        Switch control = new Switch(this);
        control.setText(title);
        control.setTextColor(TEXT);
        control.setTextSize(15);
        control.setMinHeight(dp(48));
        control.setSwitchPadding(dp(12));
        control.setThumbTintList(new ColorStateList(new int[][]{new int[]{android.R.attr.state_checked},new int[]{}},new int[]{ACCENT,MUTED}));
        control.setChecked(checked);
        append(form, control, marginTop);
        return control;
    }

    private Button button(LinearLayout form, String title, boolean primary, int marginTop, Runnable click) {
        Button button = new Button(this);
        button.setText(title);
        button.setAllCaps(false);
        button.setTextColor(primary ? INPUT : TEXT);
        button.setTextSize(primary ? 16 : 14);
        button.setTypeface(Typeface.DEFAULT, primary ? Typeface.BOLD : Typeface.NORMAL);
        button.setMinHeight(dp(primary ? 52 : 48));
        button.setPadding(dp(10), dp(8), dp(10), dp(8));
        button.setStateListAnimator(null);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(primary ? 0x26091526 : 0x33b6edff),
            surface(primary ? ACCENT : INPUT, 11, primary ? Color.TRANSPARENT : BORDER), null));
        button.setOnClickListener(view -> click.run());
        append(form, button, marginTop);
        return button;
    }

    private static void showFeedback(TextView view, String message) {
        view.setText(message == null ? I18n.t("No se pudo completar la acción.") : message);
        view.setVisibility(View.VISIBLE);
    }
}
