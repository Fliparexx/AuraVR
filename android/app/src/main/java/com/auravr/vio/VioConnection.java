// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import java.net.URI;
import java.net.URLDecoder;
import java.util.HashMap;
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
            if (link == null || link.length() > 2048) throw new IllegalArgumentException();
            URI uri = URI.create(link.trim());
            if ("auravr".equals(uri.getScheme()) && "connect".equals(uri.getRawAuthority()) &&
                "".equals(uri.getRawPath()) && uri.getRawQuery() != null && uri.getRawFragment() == null) {
                var params = new HashMap<String, String>();
                for (String field : uri.getRawQuery().split("&")) {
                    String[] pair = field.split("=", 2);
                    if (pair.length != 2 || params.put(pair[0], URLDecoder.decode(pair[1], "UTF-8")) != null)
                        throw new IllegalArgumentException();
                }
                if (params.size() != 3) throw new IllegalArgumentException();
                return wireless(params.get("server"), params.get("key"), params.get("pin"));
            }
            if ("http".equals(uri.getScheme()) && ("localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost()))
                && uri.getUserInfo() == null && (uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath()))
                && uri.getRawQuery() == null && uri.getRawFragment() == null && uri.getPort() >= 1 && uri.getPort() <= 65535)
                return usb(uri.getPort());
            String fragment = uri.getRawFragment();
            if (fragment != null && fragment.matches("vio=[0-9a-f]{64}\\.[0-9a-f]{64}"))
                return wireless(uri.toString().split("#", 2)[0], fragment.substring(4, 68), fragment.substring(69));
        } catch (IllegalArgumentException | java.io.UnsupportedEncodingException ignored) {
            // Present the same message for malformed and unsupported links.
        }
        throw new IllegalArgumentException(I18n.t("Inicia el servidor en Windows y escanea su QR actual, o pega el enlace completo de «Copiar URL»."));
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
    String pairingKey() { return key; }
    Request infoRequest() {
        var request = new Request.Builder().url(server + "/api/info");
        if (wireless()) request.header("Authorization", "Bearer " + key);
        return request.build();
    }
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
                throw new CertificateException(I18n.t("AuraVR espera un certificado del servidor."));
            }

            @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException(I18n.t("Windows no envió un certificado."));
                chain[0].checkValidity();
                try {
                    byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if (MessageDigest.isEqual(expected, actual)) return;
                } catch (GeneralSecurityException error) {
                    throw new CertificateException(I18n.t("No se pudo comprobar el certificado de AuraVR."), error);
                }
                throw new CertificateException(I18n.t("El certificado cambió. Escanea un QR nuevo en la PC."));
            }

            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, new X509TrustManager[] {trust}, null);
        // OkHttp retains its default hostname verification in addition to the paired certificate.
        return builder.sslSocketFactory(tls.getSocketFactory(), trust).build();
    }
}
