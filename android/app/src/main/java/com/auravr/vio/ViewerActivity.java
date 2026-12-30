// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLException;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import org.json.JSONException;
import okhttp3.OkHttpClient;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Response;

public final class ViewerActivity extends Activity {
    public static final String EXTRA_VIEWER_LINK = "com.auravr.vio.VIEWER_LINK";
    private static final int CAMERA_PERMISSION = 152;

    private static final int SAVE_HAND_REPORT = 153;
    private String pendingHandReport;
    private FrameLayout root;
    private WebView viewer;
    private LinearLayout messagePanel;
    private TextView message;
    private ProgressBar progress;
    private Button retry;
    private VioConnection connection;
    private Call probe;
    private OkHttpClient network;
    private ViewerTransport transport;
    private PermissionRequest cameraRequest;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private boolean failed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) pendingHandReport = state.getString("pendingHandReport");
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.setKeepScreenOn(true);
        setContentView(root);
        createMessagePanel();
        hideSystemBars();
        try {
            connection = VioConnection.parse(getIntent().getStringExtra(EXTRA_VIEWER_LINK));
            connect();
        } catch (IllegalArgumentException error) {
            showError(error.getMessage());
        }
    }

    private void createMessagePanel() {
        messagePanel = new LinearLayout(this);
        messagePanel.setOrientation(LinearLayout.VERTICAL);
        messagePanel.setGravity(Gravity.CENTER);
        messagePanel.setPadding(dp(24), dp(16), dp(24), dp(16));
        messagePanel.setBackgroundColor(0xff101722);
        root.addView(messagePanel, new FrameLayout.LayoutParams(-1, -1));
        message = new TextView(this);
        message.setTextColor(0xffe6f0f5);
        message.setTextSize(17);
        message.setGravity(Gravity.CENTER);
        messagePanel.addView(message);
        progress = new ProgressBar(this);
        LinearLayout.LayoutParams spinner = new LinearLayout.LayoutParams(dp(30), dp(30));
        spinner.topMargin = dp(16);
        messagePanel.addView(progress, spinner);
        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER);
        messagePanel.addView(actions);
        retry = addButton(actions, I18n.t("Reintentar"), this::connect);
        addButton(actions, I18n.t("Volver"), this::finish);
    }

    private Button addButton(LinearLayout parent, String text, Runnable action) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(text);
        button.setOnClickListener(view -> action.run());
        parent.addView(button);
        return button;
    }

    private void connect() {
        if (connection == null) return;
        if (probe != null) probe.cancel();
        if (viewer != null) {
            viewer.stopLoading();
            if (transport != null) transport.close();
        }
        failed = false;
        messagePanel.setVisibility(View.VISIBLE);
        message.setText(connection.wireless() ? I18n.t("Conectando con AuraVR por Wi-Fi…") : I18n.t("Conectando con AuraVR por USB…"));
        progress.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        try {
            // Check the paired server before opening the bundled viewer.
            if (network == null) network = connection.createClient();
            probe = network.newCall(connection.infoRequest());
            probe.timeout().timeout(6, TimeUnit.SECONDS);
            probe.enqueue(new Callback() {
                @Override public void onFailure(Call call, IOException error) {
                    String detail = error instanceof SSLException ? I18n.t("El certificado cambió. Vincula el QR actual de la PC.") :
                        I18n.t("No se pudo abrir AuraVR. Comprueba que el servidor esté activo y que el teléfono esté conectado.");
                    runOnUiThread(() -> { if (isCurrent(call)) showError(detail); });
                }

                @Override public void onResponse(Call call, Response response) {
                    try (response) {
                        boolean usable = isServerInfo(response);
                        int code = response.code();
                        runOnUiThread(() -> {
                            if (!isCurrent(call)) return;
                            if (!usable) {
                                showError(code == 403 ? I18n.t("El enlace caducó. Vuelve y escanea el QR actual de la PC.") :
                                    I18n.t("Esta dirección no respondió como un servidor AuraVR. Comprueba la red elegida en Windows."));
                                return;
                            }
                            try {
                                if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) ||
                                    !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)) {
                                    showError(I18n.t("Actualiza Android System WebView desde Google Play y vuelve a abrir el visor."));
                                    return;
                                }
                                if (viewer == null) createViewer();
                                viewer.loadUrl(ViewerTransport.ORIGIN + "/?auravrViewer=1&lang=" + I18n.language());
                            } catch (RuntimeException error) {
                                showError(I18n.t("Actualiza Android System WebView desde Google Play y vuelve a abrir el visor."));
                            }
                        });
                    }
                }
            });
        } catch (GeneralSecurityException error) {
            showError(I18n.t("No se pudo comprobar el certificado de AuraVR."));
        }
    }

    private static boolean isServerInfo(Response response) {
        if (!response.isSuccessful() || response.body() == null) return false;
        try {
            JSONObject info = new JSONObject(response.peekBody(4096).string());
            return info.optInt("width") > 0 && info.optInt("height") > 0 && info.optInt("fps") > 0;
        } catch (JSONException | IOException error) { return false; }
    }

    private boolean isCurrent(Call call) {
        return probe == call && !isFinishing() && !isDestroyed();
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void createViewer() {
        viewer = new WebView(this);
        viewer.setBackgroundColor(Color.BLACK);
        viewer.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = viewer.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(viewer, false);
        viewer.setWebViewClient(new ViewerClient());
        viewer.setWebChromeClient(new ViewerChrome());
        androidx.webkit.WebViewCompat.addWebMessageListener(viewer, "AuraHandReport",
            java.util.Collections.singleton(ViewerTransport.ORIGIN), (v, message, origin, mainFrame, reply) -> {
                if (!mainFrame || pendingHandReport != null ||
                    message.getType() != androidx.webkit.WebMessageCompat.TYPE_STRING) return;
                String report = message.getData();
                if (report == null || report.length() > 16000) return;
                pendingHandReport = report;
                android.content.Intent save = new android.content.Intent(android.content.Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("text/plain")
                    .putExtra(android.content.Intent.EXTRA_TITLE, "AuraVR-mandos.txt");
                try { startActivityForResult(save, SAVE_HAND_REPORT); }
                catch (android.content.ActivityNotFoundException e) { pendingHandReport = null; }
            });
        transport = new ViewerTransport(viewer, network, connection);
        root.addView(viewer, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private static boolean viewerOrigin(Uri uri) {
        return "https".equals(uri.getScheme()) && "visor.auravr.invalid".equals(uri.getEncodedAuthority());
    }

    private final class ViewerClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true; // Navigation belongs to the app. Keep the bridge on the bundled viewer.
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getEncodedPath();
            if (viewerOrigin(url) && "GET".equals(request.getMethod()) && path != null &&
                path.matches("/[a-zA-Z0-9_./-]*") && !path.contains("..")) {
                if (path.equals("/palm-motion")) return PalmMotion.request(url);
                String file = path.equals("/") ? "/index.html" : path;
                String mime = file.endsWith(".js") || file.endsWith(".mjs") ? "text/javascript" :
                    file.endsWith(".wasm") ? "application/wasm" : file.endsWith(".css") ? "text/css" :
                    file.endsWith(".html") ? "text/html" : file.endsWith(".json") ? "application/json" : "application/octet-stream";
                try {
                    return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                        getAssets().open("viewer" + file));
                } catch (IOException ignored) { }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && !failed) showError(I18n.t("Se perdió la conexión con el visor de AuraVR."));
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame()) showError(I18n.t("El servidor no pudo abrir el visor. Código HTTP ") + response.getStatusCode() + ".");
        }

        @Override public void onPageCommitVisible(WebView view, String url) {
            if (!failed && viewerOrigin(Uri.parse(url))) messagePanel.setVisibility(View.GONE);
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail details) {
            exitFullscreen();
            transport.close();
            root.removeView(view);
            view.destroy();
            viewer = null;
            showError(I18n.t("Android WebView dejó de responder. Pulsa Reintentar."));
            return true;
        }
    }

    private final class ViewerChrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (TrackingService.trackingActive || TrackingService.calibrating || !viewerOrigin(request.getOrigin()) ||
                !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else if (cameraRequest == null) {
                cameraRequest = request;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA_PERMISSION);
            } else request.deny();
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (cameraRequest == request) cameraRequest = null;
        }

        @Override public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreenView = view;
            fullscreenCallback = callback;
            root.addView(view, 1, new FrameLayout.LayoutParams(-1, -1));
            viewer.setVisibility(View.INVISIBLE);
            hideSystemBars();
        }

        @Override public void onHideCustomView() { exitFullscreen(); }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != CAMERA_PERMISSION || cameraRequest == null) return;
        PermissionRequest waiting = cameraRequest;
        cameraRequest = null;
        if (!TrackingService.trackingActive && !TrackingService.calibrating &&
                results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
            waiting.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else waiting.deny();
    }

    private void exitFullscreen() {
        if (fullscreenView == null) return;
        root.removeView(fullscreenView);
        fullscreenView = null;
        var callback = fullscreenCallback;
        fullscreenCallback = null;
        if (viewer != null) viewer.setVisibility(View.VISIBLE);
        callback.onCustomViewHidden();
        hideSystemBars();
    }

    private void showError(String text) {
        failed = true;
        exitFullscreen();
        message.setText(text);
        messagePanel.setVisibility(View.VISIBLE);
        progress.setVisibility(View.GONE);
        retry.setVisibility(connection == null ? View.GONE : View.VISIBLE);
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            var controls = getWindow().getInsetsController();
            if (controls != null) {
                controls.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controls.hide(WindowInsets.Type.systemBars());
            }
        } else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (fullscreenView != null) exitFullscreen();
        else finish();
    }

    @Override protected void onResume() {
        super.onResume();
        if (viewer != null) viewer.onResume();
    }

    @Override protected void onPause() {
        if (viewer != null) viewer.onPause();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("pendingHandReport", pendingHandReport);
    }

    @Override protected void onActivityResult(int code, int result, android.content.Intent data) {
        super.onActivityResult(code, result, data);
        if (code != SAVE_HAND_REPORT) return;
        String report = pendingHandReport;
        pendingHandReport = null;
        if (result != RESULT_OK || data == null || data.getData() == null || report == null) return;
        try (java.io.OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
            if (out == null) throw new IOException();
            out.write(report.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (IOException | SecurityException e) {
            android.widget.Toast.makeText(this, I18n.t("No se pudo guardar el informe."), android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onDestroy() {
        if (probe != null) probe.cancel();
        if (transport != null) transport.close();
        if (network != null) network.connectionPool().evictAll();
        if (cameraRequest != null) cameraRequest.deny();
        cameraRequest = null;
        exitFullscreen();
        if (viewer != null) {
            root.removeView(viewer);
            viewer.destroy();
            viewer = null;
        }
        PalmMotion.enable(false);
        PalmMotion.shareFps = 15;
        super.onDestroy();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
