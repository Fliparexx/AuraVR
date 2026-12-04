// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.net.Uri;
import java.net.URI;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLContext;
import javax.net.ssl.X509TrustManager;
import okhttp3.OkHttpClient;
import okhttp3.Request;

final class VioConnection {
    private final String server;
    private final String key;
    private final String pin;

    private VioConnection(String server, String key, String pin) {
        this.server = server;
        this.key = key;
        this.pin = pin;
    }

    static VioConnection usb(int port) {
        return new VioConnection("http://127.0.0.1:" + port, null, null);
    }

    static VioConnection parse(String link) {
        try {
            Uri uri = Uri.parse(link.trim());
            if ("auravr".equals(uri.getScheme()) && "connect".equals(uri.getAuthority()) &&
                (uri.getPath() == null || uri.getPath().isEmpty()) && uri.getFragment() == null)
                return wireless(uri.getQueryParameter("server"), uri.getQueryParameter("key"), uri.getQueryParameter("pin"));

            String fragment = uri.getEncodedFragment();
            if (fragment != null && fragment.matches("vio=[0-9a-f]{64}\\.[0-9a-f]{64}"))
                return wireless(uri.buildUpon().fragment(null).build().toString(), fragment.substring(4, 68), fragment.substring(69));
        } catch (IllegalArgumentException ignored) {
            // Present the same message for malformed and unsupported links.
        }
        throw new IllegalArgumentException("Escanea el QR de AuraVR en la PC o pega su enlace completo de conexión Wi-Fi.");
    }

    private static VioConnection wireless(String server, String key, String pin) {
        if (server == null || key == null || pin == null || !key.matches("[0-9a-f]{64}") || !pin.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException();
        URI endpoint = URI.create(server);
        String host = endpoint.getHost();
        String path = endpoint.getRawPath();
        int port = endpoint.getPort() == -1 ? 443 : endpoint.getPort();
        if (!"https".equals(endpoint.getScheme()) || host == null || !host.matches("[0-9]+(\\.[0-9]+){3}") ||
            port < 1 || port > 65535 || endpoint.getRawUserInfo() != null ||
            endpoint.getRawQuery() != null || endpoint.getRawFragment() != null || (!path.isEmpty() && !"/".equals(path)))
            throw new IllegalArgumentException();
        return new VioConnection("https://" + host + ":" + port, key, pin);
    }

    boolean wireless() { return pin != null; }
    String server() { return server; }
    String viewerUrl() { return server + "/" + (wireless() ? "#vio=" + key + "." + pin : ""); }

    Request request() {
        String websocket = wireless() ? "wss" + server.substring(5) : "ws" + server.substring(4);
        Request.Builder request = new Request.Builder().url(websocket + "/vio");
        if (wireless()) request.header("Authorization", "Bearer " + key);
        return request.build();
    }

    OkHttpClient createClient() throws GeneralSecurityException {
        OkHttpClient.Builder builder = new OkHttpClient.Builder().connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.SECONDS).pingInterval(5, TimeUnit.SECONDS)
            .followRedirects(false).followSslRedirects(false);
        if (!wireless()) return builder.build();

        byte[] expected = new byte[32];
        for (int index = 0; index < expected.length; index++)
            expected[index] = (byte)Integer.parseInt(pin.substring(2 * index, 2 * index + 2), 16);
        X509TrustManager trust = new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                throw new CertificateException("AuraVR espera un certificado del servidor.");
            }

            @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("Windows no envió un certificado.");
                chain[0].checkValidity();
                try {
                    byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if (MessageDigest.isEqual(expected, actual)) return;
                } catch (GeneralSecurityException error) {
                    throw new CertificateException("No se pudo comprobar el certificado de AuraVR.", error);
                }
                throw new CertificateException("El certificado cambió. Escanea un QR nuevo en la PC.");
            }

            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, new X509TrustManager[] {trust}, null);
        // OkHttp retains its default hostname verification in addition to the paired certificate.
        return builder.sslSocketFactory(tls.getSocketFactory(), trust).build();
    }
}
