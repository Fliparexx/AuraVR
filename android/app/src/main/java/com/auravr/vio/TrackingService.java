// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Range;
import android.util.Size;
import java.io.File;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import javax.net.ssl.SSLException;
import okhttp3.OkHttpClient;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

public final class TrackingService extends Service implements SensorEventListener {
    static volatile String status = "Seguimiento detenido.";
    private static final String CHANNEL = "auravr-vio";
    private static final long MAX_AGE_NS = 260_000_000;
    private final Object queue = new Object();
    private final ArrayDeque<Imu> imu = new ArrayDeque<>();
    private final ArrayDeque<Motion> gyro = new ArrayDeque<>();
    private final ArrayDeque<Motion> accelerometer = new ArrayDeque<>();
    private volatile boolean stopping;
    private volatile boolean failed;
    private volatile WebSocket liveSocket;
    private WebSocket connection;
    private OkHttpClient network;
    private HandlerThread cameraThread;
    private Handler handler;
    private PowerManager.WakeLock wake;
    private CameraManager cameras;
    private CameraCharacteristics characteristics;
    private CameraDevice camera;
    private CameraCaptureSession capture;
    private ImageReader reader;
    private SensorManager sensors;
    private Frame pending;
    private long lastGyro;
    private long latestImu;
    private long lastOptionalCapture;
    private float[] mount;
    private String selectedId;
    private int width, height, wantedRate, attempts;
    private boolean sendHands;
    private boolean captureStarted;
    private int networkRetries;

    private record Motion(long time, float x, float y, float z) {}
    private record Imu(long time, float ax, float ay, float az, Motion gyroscope) {}
    private record Frame(long time, byte[] pixels, boolean color) {}

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || "stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (handler != null) return START_NOT_STICKY;
        mount = intent.getFloatArrayExtra("mount");
        selectedId = intent.getStringExtra("camera");
        wantedRate = intent.getIntExtra("fps", 30);
        sendHands = intent.getBooleanExtra("hands", false);
        int port = intent.getIntExtra("port", 8080);
        if (mount == null || mount.length != 7 || selectedId == null || port < 1 || port > 65535) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String wifi = intent.getStringExtra("wifi");
        VioConnection endpoint = wifi == null ? VioConnection.usb(port) : VioConnection.parse(wifi);
        String transport = endpoint.wireless() ? "Wi-Fi" : "USB";
        Notification note = notification();
        if (Build.VERSION.SDK_INT >= 30)
            startForeground(41, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA);
        else startForeground(41, note);
        PowerManager power = (PowerManager)getSystemService(POWER_SERVICE);
        wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Auravr:Vio");
        wake.acquire();
        status = "Cargando la calibración de OpenVINS…";
        cameraThread = new HandlerThread("AuravrCapture");
        cameraThread.start();
        handler = new Handler(cameraThread.getLooper());
        new Thread(() -> estimate(endpoint, transport), "AuravrOpenVins").start();
        return START_NOT_STICKY;
    }

    private Notification notification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Seguimiento AuraVR", NotificationManager.IMPORTANCE_LOW));
        PendingIntent activity = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, TrackingService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_camera)
            .setContentTitle("AuraVR VIO").setContentText("La cámara está reservada para el seguimiento.")
            .setContentIntent(activity).addAction(new Notification.Action.Builder(null, "Detener", stop).build())
            .setOngoing(true).build();
    }

    private void estimate(VioConnection endpoint, String transport) {
        long engine = 0;
        try {
            File profile = getFilesDir();
            try (InputStream input = getAssets().open("estimator_config.yaml")) {
                Files.copy(input, new File(profile, "estimator_config.yaml").toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            double[] metadata = new double[4];
            engine = OpenVins.create(profile.getAbsolutePath(), metadata, sendHands);
            if (engine == 0) throw new IllegalArgumentException("OpenVINS no pudo iniciar el perfil.");
            width = (int)metadata[0];
            height = (int)metadata[1];
            float focal = (float)metadata[2];
            long imuMargin = Math.max(0L, Math.round(metadata[3] * 1e9)) + 4_000_000;
            if (stopping) return;
            network = endpoint.createClient();
            handler.post(() -> connect(endpoint, transport));
            double[] pose = new double[8];
            long prevFrame = 0;
            long lastStatus = 0;
            int lastState = 2;
            List<Imu> measurements = new ArrayList<>(96);
            while (!stopping) {
                Frame frame = awaitSample(imuMargin, measurements);
                for (Imu value : measurements) {
                    Motion angular = value.gyroscope();
                    OpenVins.imu(engine, value.time() * 1e-9, value.ax(), value.ay(), value.az(),
                        angular.x(), angular.y(), angular.z());
                }
                measurements.clear();
                long now = SystemClock.elapsedRealtimeNanos();
                if (frame == null || now - frame.time() > MAX_AGE_NS) {
                    if (lastState == 1 && now - prevFrame > MAX_AGE_NS) {
                        lastState = 0;
                        if (liveSocket != null) status = "Posición perdida · sigue el giro en el visor.";
                        VioPackets.pose(liveSocket, 0, now, now, null, mount);
                    }
                    continue;
                }
                int state = OpenVins.camera(engine, frame.time() * 1e-9, frame.pixels(), pose);
                now = SystemClock.elapsedRealtimeNanos();
                if (now - frame.time() > MAX_AGE_NS && state == 1) state = 0;
                if (stopping) return;
                WebSocket socket = liveSocket;
                // Hand images are sent only alongside the exact VIO frame that located them.
                VioPackets.pose(socket, state, frame.time(), now, state == 1 ? pose : null, mount);
                if (state == 1 && frame.color() && socket != null && socket.queueSize() < 96_000) {
                    byte[] jpeg = OpenVins.jpeg(engine, frame.pixels());
                    if (jpeg != null && SystemClock.elapsedRealtimeNanos() - frame.time() <= MAX_AGE_NS)
                        VioPackets.frame(socket, frame.time(), focal, jpeg);
                }
                if (socket != null && (state != lastState || now - lastStatus >= 600_000_000L)) {
                    float rate = prevFrame == 0 ? 0 : 1e9f / (frame.time() - prevFrame);
                    String phase = state == 1 ? "6DoF activo" : state == 2
                        ? "Inicializando · mantén el teléfono quieto un momento y haz un movimiento corto"
                        : "Posición perdida · sigue el giro en el visor";
                    status = String.format(Locale.ROOT, "%s · %s%n%s · %d×%d · %.0f FPS · %.0f ms · %d puntos",
                        phase, transport, thermal(), width, height, rate, (now - frame.time()) / 1e6, (int)pose[7]);
                    lastStatus = now;
                }
                lastState = state;
                prevFrame = frame.time();
            }
        } catch (InterruptedException end) {
            Thread.currentThread().interrupt();
        } catch (Exception | LinkageError error) {
            abort("OpenVINS: " + error.getMessage());
        } finally {
            if (engine != 0) OpenVins.destroy(engine);
        }
    }

    private Frame awaitSample(long margin, List<Imu> measurements) throws InterruptedException {
        synchronized (queue) {
            if (!stopping && imu.isEmpty() && (pending == null || latestImu < pending.time() + margin)) queue.wait(65);
            while (!imu.isEmpty()) measurements.add(imu.removeFirst());
            if (pending == null || latestImu < pending.time() + margin) return null;
            Frame frame = pending;
            pending = null;
            return frame;
        }
    }

    private String thermal() {
        PowerManager manager = getSystemService(PowerManager.class);
        if (Build.VERSION.SDK_INT < 29) return "estado térmico sin datos";
        return switch (manager.getCurrentThermalStatus()) {
            case PowerManager.THERMAL_STATUS_NONE -> "temperatura normal";
            case PowerManager.THERMAL_STATUS_LIGHT -> "carga térmica leve";
            case PowerManager.THERMAL_STATUS_MODERATE -> "carga térmica moderada";
            default -> "carga térmica alta";
        };
    }

    private void connect(VioConnection endpoint, String transport) {
        if (stopping) return;
        status = "Conectando a AuraVR por " + transport + "…";
        connection = network.newWebSocket(endpoint.request(), new WebSocketListener() {
            @Override public void onOpen(WebSocket socket, Response response) {
                handler.post(() -> {
                    if (stopping || socket != connection) { socket.close(1000, null); return; }
                    networkRetries = 0;
                    long now = SystemClock.elapsedRealtimeNanos();
                    VioPackets.pose(socket, 2, now, now, null, mount);
                    liveSocket = socket;
                    status = "Conectado por " + transport + " · inicializando seguimiento…";
                    // Allow the browser to release any camera before the one native session starts.
                    if (!captureStarted) {
                        captureStarted = true;
                        handler.postDelayed(TrackingService.this::prepareCapture, 400);
                    }
                });
            }
            @Override public void onFailure(WebSocket socket, Throwable error, Response response) {
                int code = response == null ? 0 : response.code();
                String detail = error instanceof SSLException ? "El certificado no coincide. Escanea el QR actual de la PC." : error.getMessage();
                handler.post(() -> disconnected(socket, endpoint, transport, code, detail, error instanceof SSLException));
            }
            @Override public void onClosing(WebSocket socket, int code, String reason) {
                socket.close(1000, null);
                handler.post(() -> {
                    if (code == 1008 && !reason.isBlank() && socket == connection && !stopping) {
                        abort(reason);
                    } else {
                        disconnected(socket, endpoint, transport, 0, "Windows cerró el seguimiento.", false);
                    }
                });
            }
        });
    }

    private void disconnected(WebSocket socket, VioConnection endpoint, String transport, int code, String detail, boolean tlsError) {
        if (stopping || socket != connection) return;
        liveSocket = null;
        connection = null;
        if (code == 401 || code == 403) {
            abort("Windows rechazó el enlace Wi-Fi. Escanea el QR actual de la PC.");
        } else if (code == 423) {
            abort("Activa Seguimiento posicional (6DoF) en AuraVR para Windows.");
        } else if (endpoint.wireless() && !tlsError && (code == 0 || code >= 500 || (code == 409 && captureStarted)) && networkRetries < 5) {
            long delay = Math.min(5000, 700L << networkRetries++);
            status = "Wi-Fi interrumpido · reconectando a la PC…";
            handler.postDelayed(() -> connect(endpoint, transport), delay);
        } else if (code == 409) {
            abort("Abre AuraVR en modo SteamVR y verifica que solo un teléfono publique seguimiento.");
        } else {
            abort("Conexión " + transport + ": " + detail + (endpoint.wireless() && !tlsError ? " Comprueba la red de la PC." : ""));
        }
    }

    private void prepareCapture() {
        if (stopping) return;
        try {
            cameras = getSystemService(CameraManager.class);
            characteristics = cameras.getCameraCharacteristics(selectedId);
            if (!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(characteristics.get(CameraCharacteristics.LENS_FACING)))
                throw new IllegalArgumentException("Selecciona la cámara trasera que corresponda al perfil.");
            if (!Integer.valueOf(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME).equals(
                characteristics.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE)))
                throw new IllegalArgumentException("La cámara seleccionada no declara reloj REALTIME. No se puede sincronizar con la IMU.");
            StreamConfigurationMap map = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size[] sizes = map == null ? null : map.getOutputSizes(ImageFormat.YUV_420_888);
            if (sizes == null || !Arrays.asList(sizes).contains(new Size(width, height)))
                throw new IllegalArgumentException("Camera2 no ofrece el modo calibrado " + width + "×" + height + " YUV.");
            sensors = getSystemService(SensorManager.class);
            Sensor a = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            Sensor g = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            if (a == null || g == null || !sensors.registerListener(this, a, 5000, handler) ||
                !sensors.registerListener(this, g, 5000, handler))
                throw new IllegalArgumentException("No se pudo abrir el acelerómetro y el giroscopio.");
            reader = ImageReader.newInstance(width, height, ImageFormat.YUV_420_888, 3);
            reader.setOnImageAvailableListener(this::acceptImage, handler);
            openCamera();
        } catch (Exception error) {
            abort("Cámara: " + error.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    private void openCamera() {
        if (stopping) return;
        try {
            cameras.openCamera(selectedId, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice opened) {
                    if (stopping) { opened.close(); return; }
                    camera = opened;
                    configureCapture(opened);
                }
                @Override public void onDisconnected(CameraDevice closed) {
                    closed.close();
                    if (!stopping) abort("La cámara se desconectó.");
                }
                @Override public void onError(CameraDevice device, int code) {
                    device.close();
                    if (stopping) return;
                    if ((code == ERROR_CAMERA_IN_USE || code == ERROR_MAX_CAMERAS_IN_USE) && ++attempts < 5) {
                        status = "Esperando a que el navegador libere la cámara…";
                        handler.postDelayed(TrackingService.this::openCamera, 500);
                    } else abort("Camera2 no pudo abrir la cámara: " + code);
                }
            }, handler);
        } catch (Exception error) {
            abort("Camera2: " + error.getMessage());
        }
    }

    private void configureCapture(CameraDevice device) {
        try {
            CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            request.addTarget(reader.getSurface());
            request.set(CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE, CaptureRequest.CONTROL_VIDEO_STABILIZATION_MODE_OFF);
            int[] stabilization = characteristics.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION);
            if (stabilization != null && Arrays.stream(stabilization).anyMatch(mode -> mode == CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_OFF))
                request.set(CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE, CaptureRequest.LENS_OPTICAL_STABILIZATION_MODE_OFF);
            Range<Integer>[] ranges = characteristics.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
            Range<Integer> target = null;
            int best = Integer.MAX_VALUE;
            if (ranges != null) for (Range<Integer> range : ranges) {
                int score = 3 * Math.abs(range.getUpper() - wantedRate) + Math.abs(range.getLower() - wantedRate);
                if (score < best) { best = score; target = range; }
            }
            if (target != null) request.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, target);
            List<android.view.Surface> surfaces = Collections.singletonList(reader.getSurface());
            device.createCaptureSession(surfaces, new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession session) {
                    if (stopping) { session.close(); return; }
                    capture = session;
                    try { session.setRepeatingRequest(request.build(), null, handler); }
                    catch (Exception error) { abort("No se pudo iniciar la captura: " + error.getMessage()); }
                }
                @Override public void onConfigureFailed(CameraCaptureSession session) {
                    session.close();
                    if (!stopping) abort("La cámara rechazó la resolución calibrada.");
                }
            }, handler);
        } catch (Exception error) {
            abort("Configuración Camera2: " + error.getMessage());
        }
    }

    private void acceptImage(ImageReader source) {
        if (stopping) return;
        try (Image image = source.acquireLatestImage()) {
            if (image == null) return;
            long timestamp = image.getTimestamp();
            long age = SystemClock.elapsedRealtimeNanos() - timestamp;
            if (age < -5_000_000L || age > MAX_AGE_NS) return;
            if (!image.getCropRect().equals(new Rect(0, 0, width, height)))
                throw new IllegalStateException("Camera2 cambió el recorte del perfil calibrado.");
            boolean color = sendHands && timestamp - lastOptionalCapture >= 66_000_000L;
            int lumaLength = width * height;
            byte[] pixels = new byte[color ? lumaLength * 3 / 2 : lumaLength];
            Image.Plane[] planes = image.getPlanes();
            copyPlane(planes[0], width, height, pixels, 0, 1);
            if (color) {
                copyPlane(planes[2], width / 2, height / 2, pixels, lumaLength, 2);
                copyPlane(planes[1], width / 2, height / 2, pixels, lumaLength + 1, 2);
                lastOptionalCapture = timestamp;
            }
            synchronized (queue) {
                pending = new Frame(timestamp, pixels, color);
                queue.notifyAll();
            }
        } catch (RuntimeException error) {
            abort("Fotograma Camera2: " + error.getMessage());
        }
    }

    private static void copyPlane(Image.Plane plane, int width, int height, byte[] target, int base, int step) {
        ByteBuffer input = plane.getBuffer();
        int origin = input.position();
        int rowStride = plane.getRowStride();
        int pixelStride = plane.getPixelStride();
        for (int row = 0; row < height; row++) {
            int rowStart = origin + row * rowStride;
            if (pixelStride == 1 && step == 1) {
                input.position(rowStart);
                input.get(target, base + row * width, width);
            } else for (int col = 0; col < width; col++) {
                target[base + (row * width + col) * step] = input.get(rowStart + col * pixelStride);
            }
        }
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override public void onSensorChanged(SensorEvent event) {
        if (stopping) return;
        float x = event.values[0], y = event.values[1], z = event.values[2];
        if (!Float.isFinite(x) || !Float.isFinite(y) || !Float.isFinite(z)) return;
        Motion value = new Motion(event.timestamp, x, y, z);
        if (event.sensor.getType() == Sensor.TYPE_GYROSCOPE) {
            if (value.time() <= lastGyro) return;
            lastGyro = value.time();
            gyro.add(value);
            while (gyro.size() > 65) gyro.removeFirst();
        } else {
            if (!accelerometer.isEmpty() && value.time() <= accelerometer.getLast().time()) return;
            accelerometer.add(value);
            while (accelerometer.size() > 16) accelerometer.removeFirst();
        }
        if (gyro.isEmpty() || accelerometer.size() < 2) return;
        synchronized (queue) {
            while (!gyro.isEmpty() && gyro.getFirst().time() <= accelerometer.getLast().time()) {
                Motion angular = gyro.removeFirst();
                Motion before = null;
                Motion after = null;
                for (Motion sample : accelerometer) {
                    if (sample.time() >= angular.time()) { after = sample; break; }
                    before = sample;
                }
                if (before == null || after == null) continue;
                float fraction = (float)(angular.time() - before.time()) / (after.time() - before.time());
                imu.add(new Imu(angular.time(), blend(before.x(), after.x(), fraction), blend(before.y(), after.y(), fraction),
                    blend(before.z(), after.z(), fraction), angular));
                latestImu = angular.time();
            }
            while (imu.size() > 400) imu.removeFirst();
            queue.notifyAll();
        }
    }

    private static float blend(float a, float b, float fraction) { return a + (b - a) * fraction; }

    private void abort(String message) {
        stopping = true;
        failed = true;
        status = message;
        stopSelf();
    }

    @Override public void onDestroy() {
        stopping = true;
        synchronized (queue) { queue.notifyAll(); }
        if (wake != null && wake.isHeld()) wake.release();
        if (handler != null) handler.post(() -> {
            if (sensors != null) sensors.unregisterListener(this);
            if (capture != null) capture.close();
            if (camera != null) camera.close();
            if (reader != null) reader.close();
            if (connection != null) connection.close(1000, "Seguimiento detenido.");
            if (network != null) {
                network.connectionPool().evictAll();
                network.dispatcher().executorService().shutdown();
            }
            cameraThread.quitSafely();
        });
        if (!failed) status = "Seguimiento detenido.";
        super.onDestroy();
    }
}
