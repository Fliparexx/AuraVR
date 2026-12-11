// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import java.util.Collections;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;
import org.json.JSONException;
import org.json.JSONObject;

/** The bundled viewer can only communicate with /ws on the paired PC. */
final class ViewerTransport {
    static final String ORIGIN = "https://visor.auravr.invalid";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final OkHttpClient client;
    private final VioConnection pairing;
    private volatile Session active;

    ViewerTransport(WebView viewer, OkHttpClient client, VioConnection pairing) {
        this.client = client;
        this.pairing = pairing;
        WebViewCompat.addWebMessageListener(viewer, "AuraVRStream", Collections.singleton(ORIGIN),
            (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame) return;
                if (message.getType() == WebMessageCompat.TYPE_STRING && "@open".equals(message.getData())) {
                    close();
                    Session session = new Session(reply);
                    active = session;
                    session.socket = client.newWebSocket(new Request.Builder().url(pairing.server() + "/ws").build(), session);
                } else if (active != null && active.reply == reply) active.send(message);
            });
    }

    void close() {
        Session old = active;
        active = null;
        if (old != null) old.socket.cancel();
    }

    private final class Session extends WebSocketListener {
        final JavaScriptReplyProxy reply;
        final Semaphore slots = new Semaphore(6);
        WebSocket socket;
        int outstanding;

        Session(JavaScriptReplyProxy reply) { this.reply = reply; }

        void send(WebMessageCompat message) {
            if (message.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
                byte[] data = message.getArrayBuffer();
                if (data.length > 4096 || !socket.send(ByteString.of(data))) { socket.cancel(); return; }
                reply.postMessage("@sent:" + data.length);
                return;
            }
            String text = message.getData();
            if ("@ack".equals(text)) {
                if (outstanding > 0) { outstanding--; slots.release(); }
                return;
            }
            if (text == null || text.length() > 4096) return;
            try {
                JSONObject command = new JSONObject(text);
                if ("caps".equals(command.optString("type")) && pairing.wireless())
                    command.put("vioKey", pairing.pairingKey());
                if (!socket.send(command.toString())) socket.cancel();
            } catch (JSONException ignored) { }
        }

        private void dispatch(Runnable action) {
            main.post(() -> { if (active == this) action.run(); });
        }

        @Override public void onOpen(WebSocket socket, Response response) {
            dispatch(() -> reply.postMessage("@opened"));
        }

        @Override public void onMessage(WebSocket socket, String text) {
            // Server controls are JSON. Reserve @ commands for the local transport.
            if (text.startsWith("{")) deliver(() -> reply.postMessage(text));
        }

        @Override public void onMessage(WebSocket socket, ByteString bytes) {
            deliver(() -> reply.postMessage(bytes.toByteArray()));
        }

        private void deliver(Runnable post) {
            // Backpressure the network reader if the renderer stalls instead of queuing video on the UI thread.
            try {
                while (active == this) {
                    if (!slots.tryAcquire(200, TimeUnit.MILLISECONDS)) continue;
                    dispatch(() -> { outstanding++; post.run(); });
                    return;
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                socket.cancel();
            }
        }

        @Override public void onClosing(WebSocket socket, int code, String reason) { socket.close(1000, null); }
        @Override public void onClosed(WebSocket socket, int code, String reason) { ended(); }
        @Override public void onFailure(WebSocket socket, Throwable error, Response response) { ended(); }
        private void ended() {
            dispatch(() -> { active = null; reply.postMessage("@closed"); });
        }
    }
}
