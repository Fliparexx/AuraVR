// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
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
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLException;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.Request;
import okhttp3.Response;

public final class ViewerActivity extends Activity {
    public static final String EXTRA_VIEWER_LINK = "com.auravr.vio.VIEWER_LINK";
    private static final int CAMERA_PERMISSION = 152;

    private FrameLayout root;
    private WebView viewer;
    private LinearLayout messagePanel;
    private TextView message;
    private ProgressBar progress;
    private Button retry;
    private Button browser;
    private VioConnection connection;
    private Uri origin;
    private Call probe;
    private X509Certificate verifiedLeaf;
    private PermissionRequest cameraRequest;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private boolean failed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.setKeepScreenOn(true);
        setContentView(root);
        createMessagePanel();
        hideSystemBars();
        try {
            connection = parseLink(getIntent().getStringExtra(EXTRA_VIEWER_LINK));
            origin = Uri.parse(connection.server());
            connect();
        } catch (IllegalArgumentException error) {
            showError(error.getMessage());
        }
    }

    private static VioConnection parseLink(String link) {
        if (link == null) throw new IllegalArgumentException("Vincula AuraVR con la PC para abrir el visor.");
        Uri uri = Uri.parse(link);
        if ("http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost()) && uri.getPort() >= 1 &&
            uri.getPort() <= 65535 && uri.getUserInfo() == null && "/".equals(uri.getPath()) &&
            uri.getEncodedQuery() == null && uri.getEncodedFragment() == null)
            return VioConnection.usb(uri.getPort());
        return VioConnection.parse(link);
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
        retry = addButton(actions, "Reintentar", this::connect);
        browser = addButton(actions, "Abrir en navegador", this::openBrowser);
        addButton(actions, "Volver", this::finish);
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
            viewer.clearSslPreferences();
        }
        verifiedLeaf = null;
        failed = false;
        messagePanel.setVisibility(View.VISIBLE);
        message.setText(connection.wireless() ? "Conectando con AuraVR por Wi-Fi…" : "Conectando con AuraVR por USB…");
        progress.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        browser.setVisibility(View.GONE);
        try {
            // Verify the saved QR pin and host before the WebView executes any remote content.
            var network = connection.createClient().newBuilder().callTimeout(6, TimeUnit.SECONDS).build();
            Request request = new Request.Builder().url(connection.server() + "/api/info").build();
            probe = network.newCall(request);
            probe.enqueue(new Callback() {
                @Override public void onFailure(Call call, IOException error) {
                    String detail = error instanceof SSLException ? "El certificado cambió. Vincula el QR actual de la PC." :
                        "No se pudo abrir AuraVR. Comprueba que el servidor esté activo y que el teléfono esté conectado.";
                    runOnUiThread(() -> { if (isCurrent(call)) showError(detail); });
                }

                @Override public void onResponse(Call call, Response response) {
                    try (response) {
                        var handshake = response.handshake();
                        X509Certificate leaf = handshake != null && !handshake.peerCertificates().isEmpty() &&
                            handshake.peerCertificates().get(0) instanceof X509Certificate x509 ? x509 : null;
                        boolean usable = response.isSuccessful() && (!connection.wireless() || leaf != null);
                        runOnUiThread(() -> {
                            if (!isCurrent(call)) return;
                            if (!usable) {
                                showError("Esta dirección no respondió como un servidor AuraVR.");
                                return;
                            }
                            verifiedLeaf = leaf;
                            try {
                                if (viewer == null) createViewer();
                                var link = Uri.parse(connection.viewerUrl()).buildUpon()
                                    .appendQueryParameter("auravrViewer", "1").build();
                                viewer.loadUrl(link.toString());
                            } catch (RuntimeException error) {
                                showError("Android WebView no está disponible. Abre el visor en el navegador.");
                            }
                        });
                    }
                }
            });
        } catch (GeneralSecurityException error) {
            showError("No se pudo comprobar el certificado de AuraVR.");
        }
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
        root.addView(viewer, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private boolean sameOrigin(Uri candidate, boolean allowWebSocket) {
        String scheme = candidate.getScheme();
        if (allowWebSocket && "wss".equals(scheme)) scheme = "https";
        int port = candidate.getPort();
        if (port == -1) port = "https".equals(scheme) ? 443 : 80;
        return origin.getScheme().equals(scheme) && origin.getHost().equals(candidate.getHost()) &&
            origin.getPort() == port && candidate.getUserInfo() == null;
    }

    private boolean isPinnedCertificate(SslError error) {
        // Only the untrusted local issuer may be replaced by a QR-authenticated leaf.
        if (verifiedLeaf == null || error.getCertificate() == null || error.getUrl() == null ||
            error.getPrimaryError() != SslError.SSL_UNTRUSTED || !sameOrigin(Uri.parse(error.getUrl()), true))
            return false;
        try {
            SslCertificate presented = error.getCertificate();
            X509Certificate actual;
            if (Build.VERSION.SDK_INT >= 29) actual = presented.getX509Certificate();
            else {
                Bundle saved = SslCertificate.saveState(presented);
                byte[] der = saved == null ? null : saved.getByteArray("x509-certificate");
                if (der == null) return false;
                actual = (X509Certificate) CertificateFactory.getInstance("X.509")
                    .generateCertificate(new ByteArrayInputStream(der));
            }
            if (actual == null) return false;
            actual.checkValidity();
            // The same leaf already passed OkHttp's IP SAN verification for this host.
            return verifiedLeaf.equals(actual);
        } catch (GeneralSecurityException errorReadingCertificate) {
            return false;
        }
    }

    private final class ViewerClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !sameOrigin(request.getUrl(), false);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = url.getScheme();
            if (("http".equals(scheme) || "https".equals(scheme)) && !sameOrigin(url, false))
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            return null;
        }

        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            if (isPinnedCertificate(error)) {
                handler.proceed();
            } else {
                handler.cancel();
                showError("No coincide el certificado del visor. Vincula el QR actual de AuraVR.");
            }
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && !failed) showError("Se perdió la conexión con el visor de AuraVR.");
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame()) showError("El servidor no pudo abrir el visor. Código HTTP " + response.getStatusCode() + ".");
        }

        @Override public void onPageCommitVisible(WebView view, String url) {
            if (!failed && sameOrigin(Uri.parse(url), false)) messagePanel.setVisibility(View.GONE);
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail details) {
            exitFullscreen();
            root.removeView(view);
            view.destroy();
            viewer = null;
            showError("Android WebView dejó de responder. Reintenta o abre el visor en el navegador.");
            return true;
        }
    }

    private final class ViewerChrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!sameOrigin(request.getOrigin(), false) ||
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
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED)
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
        browser.setVisibility(connection == null ? View.GONE : View.VISIBLE);
    }

    private void openBrowser() {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(connection.viewerUrl()))); }
        catch (RuntimeException error) { message.setText("Android no encontró un navegador para abrir el visor."); }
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

    @Override protected void onDestroy() {
        if (probe != null) probe.cancel();
        if (cameraRequest != null) cameraRequest.deny();
        cameraRequest = null;
        exitFullscreen();
        if (viewer != null) {
            root.removeView(viewer);
            viewer.destroy();
            viewer = null;
        }
        super.onDestroy();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
