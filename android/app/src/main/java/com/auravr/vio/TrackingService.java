// SPDX-License-Identifier: GPL-3.0-only
package com.auravr.vio;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.Context;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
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
import android.view.Display;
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
import java.util.TreeSet;
import javax.net.ssl.SSLException;
import okhttp3.OkHttpClient;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONArray;
import org.json.JSONObject;

public final class TrackingService extends Service implements SensorEventListener {
    static volatile String status = "Seguimiento detenido.";
    static volatile boolean calibrating;
    static volatile boolean trackingActive;
    static volatile boolean usingArCore;
    static final String EXTRA_AR = "arcore";
    static volatile boolean diagnosing;
    static volatile LocalTrackingDiagnostic localDiagnostic;
    static volatile Bitmap calibrationPreview;
    static final String ACTION_CALIBRATE = "com.auravr.vio.CALIBRATE";
    static final String ACTION_FINISH_CALIBRATION = "com.auravr.vio.FINISH_CALIBRATION";
    static final String ACTION_DIAGNOSE = "com.auravr.vio.DIAGNOSE";
    static final String ACTION_FINISH_DIAGNOSIS = "com.auravr.vio.FINISH_DIAGNOSIS";
    private static final String CHANNEL = "auravr-vio";
    private static final long MAX_AGE_NS = LocalTrackingDiagnostic.MAX_AGE_NS;
    private static final int CALIBRATION_SECONDS = 75;
    private final Object queue = new Object();
    private final ArrayDeque<Imu> imu = new ArrayDeque<>();
    private final ArrayDeque<Motion> gyro = new ArrayDeque<>();
    private final ArrayDeque<Motion> accelerometer = new ArrayDeque<>();
    private volatile boolean stopping;
    private volatile boolean preserveStatus;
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
    private Frame latestColor;
    private long lastHandAttempt;
    private long lastGyro;
    private long latestImu;
    private long lastOptionalCapture;
    private float[] mount;
    private String selectedId;
    private int width, height, wantedRate, attempts;
    private boolean sendHands;
    private CaptureRequest.Builder handRequest;
    private int appliedShareFps;
    private boolean captureStarted;
    private boolean useAr, arTracked;
    private ArCamera ar;
    private long arStatusTime, arPrevious, arLastFrame;
    private int arState = -1;
    private int networkRetries;
    private boolean calibrationMode;
    private LocalTrackingDiagnostic diagnostic;
    private boolean savingCalibration;
    private CalibrationCapture calibration;
    private long calibrationDeadline;
    private long lastPreview;
    private long lastCalibrationStatus;
    private int sensorOrientation;
    private float manualFocus = -1;
    private final TreeSet<String> activePhysicalIds = new TreeSet<>();
    private JSONObject calibrationSession;

    private record Motion(long time, float x, float y, float z) {}
    private record Imu(long time, float ax, float ay, float az, Motion gyroscope) {}
    private record Frame(long time, byte[] pixels, boolean color) {}

    @Override public IBinder onBind(Intent intent) { return null; }

    static File calibrationArchive(Context context) { return new File(context.getFilesDir(), "AuraVR-calibracion.zip"); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_FINISH_DIAGNOSIS.equals(intent.getAction())) {
            if (diagnostic != null || handler == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_FINISH_CALIBRATION.equals(intent.getAction())) {
            if (calibrationMode && handler != null) handler.post(this::finishCalibration);
            else if (handler == null) stopSelf();
            return START_NOT_STICKY;
        }
        if (intent == null || "stop".equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (handler != null) return START_NOT_STICKY;
        calibrationMode = ACTION_CALIBRATE.equals(intent.getAction());
        useAr = !calibrationMode && intent.getBooleanExtra(EXTRA_AR, false);
        boolean standalone = ACTION_DIAGNOSE.equals(intent.getAction());
        mount = intent.getFloatArrayExtra("mount");
        selectedId = intent.getStringExtra("camera");
        wantedRate = intent.getIntExtra("fps", 30);
        sendHands = !standalone && intent.getBooleanExtra("hands", false);
        int port = intent.getIntExtra("port", 8080);
        if (selectedId == null || wantedRate < 15 || wantedRate > 60 ||
            (!calibrationMode && !standalone && (mount == null || mount.length != 7 || port < 1 || port > 65535))) {
            stopSelf();
            return START_NOT_STICKY;
        }
        Notification note = notification();
        if (Build.VERSION.SDK_INT >= 30)
            startForeground(41, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA);
        else startForeground(41, note);
        PowerManager power = (PowerManager)getSystemService(POWER_SERVICE);
        wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Auravr:Vio");
        wake.acquire();
        cameraThread = new HandlerThread("AuravrCapture");
        cameraThread.start();
        handler = new Handler(cameraThread.getLooper());
        if (calibrationMode) {
            calibrating = true;
            calibrationPreview = null;
            status = I18n.t("Preparando la cámara y los sensores…");
            handler.post(this::prepareCapture);
            handler.postDelayed(() -> {
                if (!stopping && !savingCalibration && calibrationDeadline == 0)
                    abort(I18n.t("No llegaron fotogramas sincronizados. Cierra la cámara y vuelve a intentarlo."));
            }, 15_000);
        } else {
            usingArCore = useAr;
            trackingActive = true;
            if (standalone) {
                diagnostic = new LocalTrackingDiagnostic(SystemClock::elapsedRealtimeNanos);
                localDiagnostic = diagnostic;
                diagnosing = true;
                status = I18n.t("Preparando la prueba local…");
                if (useAr) handler.post(this::startAr);
                else new Thread(() -> estimate(null, "Local"), "AuravrOpenVins").start();
                return START_NOT_STICKY;
            }
            String wifi = intent.getStringExtra("wifi");
            VioConnection endpoint = wifi == null ? VioConnection.usb(port) : VioConnection.parse(wifi);
            String transport = endpoint.wireless() ? "Wi-Fi" : "USB";
            if (useAr) {
                handler.post(() -> {
                    if (stopping) return;
                    try {
                        network = endpoint.createClient();
                        connect(endpoint, transport);
                    } catch (Exception e) {
                        abort(I18n.t("Conexión ") + transport + " · " + e.getClass().getSimpleName());
                    }
                });
            } else {
                status = I18n.t("Cargando la calibración de OpenVINS…");
                new Thread(() -> estimate(endpoint, transport), "AuravrOpenVins").start();
            }
        }
        return START_NOT_STICKY;
    }

    private Notification notification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, I18n.t("Seguimiento AuraVR"), NotificationManager.IMPORTANCE_LOW));
        PendingIntent activity = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        String action = calibrationMode ? ACTION_FINISH_CALIBRATION : "stop";
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, TrackingService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_camera)
            .setContentTitle("AuraVR VIO").setContentText(calibrationMode ? I18n.t("Grabación de calibración local.") : I18n.t("La cámara está reservada para el seguimiento."))
            .setContentIntent(activity).addAction(new Notification.Action.Builder(null, calibrationMode ? I18n.t("Guardar") : I18n.t("Detener"), stop).build())
            .setOngoing(true).build();
    }

    private void estimate(VioConnection endpoint, String transport) {
        long engine = 0;
        try {
            File profile = getFilesDir();
            try (InputStream input = getAssets().open("estimator_config.yaml")) {
                Files.copy(input, new File(profile, "estimator_config.yaml").toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            double[] metadata = new double[5];
            engine = OpenVins.create(profile.getAbsolutePath(), metadata, sendHands);
            if (engine == 0) throw new IllegalArgumentException(I18n.t("OpenVINS no pudo iniciar el perfil."));
            width = (int)metadata[0];
            height = (int)metadata[1];
            manualFocus = (float)metadata[4];
            float focal = (float)metadata[2];
            long imuMargin = Math.max(0L, Math.round(metadata[3] * 1e9)) + 4_000_000;
            if (stopping) return;
            if (diagnostic != null) {
                diagnostic.mode(width, height, wantedRate, metadata[3]);
                handler.post(this::prepareCapture);
            } else {
                network = endpoint.createClient();
                handler.post(() -> connect(endpoint, transport));
            }
            double[] pose = new double[diagnostic == null ? 8 : 11];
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
                if (diagnostic != null && !measurements.isEmpty()) diagnostic.imu(measurements.size());
                measurements.clear();
                long now = SystemClock.elapsedRealtimeNanos();
                if (frame == null || now - frame.time() > MAX_AGE_NS) {
                    if (diagnostic != null) {
                        if (frame == null) diagnostic.waiting(now);
                        else diagnostic.frame(frame.time(), now, null, LocalTrackingDiagnostic.STALE_INPUT);
                    }
                    if (lastState == 1 && now - prevFrame > MAX_AGE_NS) {
                        lastState = 0;
                        if (liveSocket != null) status = I18n.t("Posición perdida · sigue el giro en el visor.");
                        VioPackets.pose(liveSocket, 0, now, now, null, mount);
                    }
                    // Camera2 can still see the hands if the synchronized IMU stream stalls.
                    if (sendHands && now - prevFrame > MAX_AGE_NS) sendLatestDiscovery(engine, focal);
                    continue;
                }
                int state = OpenVins.camera(engine, frame.time() * 1e-9, frame.pixels(), pose);
                now = SystemClock.elapsedRealtimeNanos();
                boolean tooLate = now - frame.time() > MAX_AGE_NS && state == 1;
                if (tooLate) state = 0;
                if (stopping) return;
                if (diagnostic != null)
                    diagnostic.frame(frame.time(), now, pose, tooLate ? LocalTrackingDiagnostic.SLOW_ENGINE : (int)pose[8]);
                WebSocket socket = liveSocket;
                VioPackets.pose(socket, state, frame.time(), now, state == 1 ? pose : null, mount);
                if (frame.color()) sendHandFrame(engine, focal, frame, state != 1);
                if (tooLate && sendHands) sendLatestDiscovery(engine, focal);
                if (socket != null && (state != lastState || now - lastStatus >= 600_000_000L)) {
                    float rate = prevFrame == 0 ? 0 : 1e9f / (frame.time() - prevFrame);
                    String phase = state == 1 ? I18n.t("6DoF activo") : state == 2
                        ? I18n.t("Inicializando · mantén el teléfono quieto un momento y haz un movimiento corto")
                        : I18n.t("Posición perdida · sigue el giro en el visor");
                    status = String.format(Locale.ROOT, I18n.t("%s · %s%n%s · %d×%d · %.0f FPS · %.0f ms · %d puntos"),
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
            PalmMotion.clearFrames();
            PalmMotion.resetCapture();
            if (engine != 0) OpenVins.destroy(engine);
        }
    }

    private void sendLatestDiscovery(long engine, float focal) {
        Frame preview;
        synchronized (queue) { preview = latestColor; }
        if (preview != null) sendHandFrame(engine, focal, preview, true);
    }

    private void sendHandFrame(long engine, float focal, Frame frame, boolean detectionOnly) {
        WebSocket socket = liveSocket;
        if (socket == null || stopping || frame.time() <= lastHandAttempt || socket.queueSize() >= 96_000 ||
            SystemClock.elapsedRealtimeNanos() - frame.time() > MAX_AGE_NS) return;
        lastHandAttempt = frame.time();
        byte[] jpeg = OpenVins.jpeg(engine, frame.pixels());
        if (jpeg != null && SystemClock.elapsedRealtimeNanos() - frame.time() <= MAX_AGE_NS) {
            PalmMotion.remember(frame.time(), jpeg);
            VioPackets.frame(socket, frame.time(), focal, jpeg, detectionOnly);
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
        if (Build.VERSION.SDK_INT < 29) return I18n.t("estado térmico sin datos");
        return switch (manager.getCurrentThermalStatus()) {
            case PowerManager.THERMAL_STATUS_NONE -> I18n.t("temperatura normal");
            case PowerManager.THERMAL_STATUS_LIGHT -> I18n.t("carga térmica leve");
            case PowerManager.THERMAL_STATUS_MODERATE -> I18n.t("carga térmica moderada");
            default -> I18n.t("carga térmica alta");
        };
    }

    private void connect(VioConnection endpoint, String transport) {
        if (stopping) return;
        status = I18n.t("Conectando a AuraVR por ") + transport + "…";
        connection = network.newWebSocket(endpoint.request(), new WebSocketListener() {
            @Override public void onOpen(WebSocket socket, Response response) {
                handler.post(() -> {
                    if (stopping || socket != connection) { socket.close(1000, null); return; }
                    networkRetries = 0;
                    long now = SystemClock.elapsedRealtimeNanos();
                    VioPackets.pose(socket, 2, now, now, null, mount);
                    liveSocket = socket;
                    status = I18n.t("Conectado por ") + transport + I18n.t(" · inicializando seguimiento…");
                    // Allow the browser to release any camera before the one native session starts.
                    if (!captureStarted) {
                        captureStarted = true;
                        handler.postDelayed(() -> {
                            if (useAr) startAr();
                            else prepareCapture();
                        }, 400);
                    }
                });
            }
            @Override public void onFailure(WebSocket socket, Throwable error, Response response) {
                int code = response == null ? 0 : response.code();
                String detail = error instanceof SSLException ? I18n.t("El certificado no coincide. Escanea el QR actual de la PC.") : error.getMessage();
                handler.post(() -> disconnected(socket, endpoint, transport, code, detail, error instanceof SSLException));
            }
            @Override public void onClosing(WebSocket socket, int code, String reason) {
                socket.close(1000, null);
                handler.post(() -> {
                    if (code == 1008 && !reason.isBlank() && socket == connection && !stopping) {
                        abort(I18n.t(reason));
                    } else {
                        disconnected(socket, endpoint, transport, 0, I18n.t("Windows cerró el seguimiento."), false);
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
            abort(I18n.t("Windows rechazó el enlace Wi-Fi. Escanea el QR actual de la PC."));
        } else if (code == 423) {
            abort(I18n.t("Activa Seguimiento posicional (6DoF) en AuraVR para Windows."));
        } else if (endpoint.wireless() && !tlsError && (code == 0 || code >= 500 || (code == 409 && captureStarted)) && networkRetries < 5) {
            long delay = Math.min(5000, 700L << networkRetries++);
            status = I18n.t("Wi-Fi interrumpido · reconectando a la PC…");
            handler.postDelayed(() -> connect(endpoint, transport), delay);
        } else if (code == 409) {
            abort(I18n.t("Abre AuraVR en modo SteamVR y verifica que solo un teléfono publique seguimiento."));
        } else {
            abort(I18n.t("Conexión ") + transport + ": " + detail + (endpoint.wireless() && !tlsError ? I18n.t(" Comprueba la red de la PC.") : ""));
        }
    }

    private void startAr() {
        if (stopping) return;
        try {
            ar = new ArCamera();
            ar.open(this);
            if (diagnostic != null) diagnostic.arMode(ar.width, ar.height);
            PalmMotion.targetMaxFps = ar.maxRate;
            arLastFrame = SystemClock.elapsedRealtimeNanos();
            handler.post(this::updateAr);
        } catch (Exception | LinkageError e) {
            abort(I18n.t("ARCore no pudo iniciar la cámara.") + " " + e.getClass().getSimpleName());
        }
    }

    private void updateAr() {
        if (stopping) return;
        try {
            var frame = ar.next();
            long now = SystemClock.elapsedRealtimeNanos();
            if (stopping) return;
            WebSocket socket = liveSocket;
            if (frame == null) {
                if (now - arLastFrame > MAX_AGE_NS) {
                    if (diagnostic != null) diagnostic.waiting(now);
                    if (arState == 1) {
                        arState = 0;
                        status = I18n.t("Posición perdida · sigue el giro en el visor.");
                        VioPackets.pose(socket, 0, now, now, null, mount);
                    }
                }
                if (now - arLastFrame > 10_000_000_000L) {
                    abort("ARCore · " + I18n.t("Dejaron de llegar imágenes de la cámara"));
                    return;
                }
                handler.postDelayed(this::updateAr, 8);
                return;
            }
            arLastFrame = now;
            long timestamp = ar.time, age = now - timestamp;
            int state = ArFrameClock.state(ar.reason.isEmpty(), arTracked, age);
            if (state == 1) arTracked = true;
            String reason = age > 250_000_000L ? "TIMEOUT" : ar.reason;
            if (diagnostic != null) diagnostic.arFrame(timestamp, now, ar.values, state, reason);
            if (socket != null) {
                VioPackets.pose(socket, state, timestamp, now, state == 1 ? ar.values : null, mount);
                if (arState != state || now - arStatusTime > 600_000_000L) {
                    String phase = state == 1 ? I18n.t("6DoF activo") :
                        state == 2 ? I18n.t("Mueve el teléfono lentamente para reconocer la habitación.") :
                        I18n.t("Posición perdida · sigue el giro en el visor");
                    float rate = arPrevious == 0 ? 0 : 1e9f / (timestamp - arPrevious);
                    String help = LocalTrackingDiagnostic.arHelp(reason);
                    status = phase + String.format(Locale.ROOT, "%nARCore · %d×%d · %.0f FPS · %.0f ms",
                        ar.width, ar.height, rate, age / 1e6) +
                        (state == 1 || help.isEmpty() || phase.equals(help) ? "" : "\n" + help);
                    arStatusTime = now;
                }
                if (sendHands && socket.queueSize() < 96_000 && age < MAX_AGE_NS) {
                    PalmMotion.capture(timestamp, 0);
                    var image = ar.hands(frame);
                    if (image != null && SystemClock.elapsedRealtimeNanos() - timestamp < MAX_AGE_NS) {
                        PalmMotion.remember(timestamp, image.jpeg());
                        VioPackets.frame(socket, timestamp, image.focal(), image.jpeg(), state != 1);
                    }
                }
            }
            arState = state;
            arPrevious = timestamp;
            handler.post(this::updateAr);
        } catch (Exception | LinkageError e) {
            if (!stopping) abort("ARCore · " + e.getClass().getSimpleName());
        }
    }

    private void prepareCapture() {
        if (stopping) return;
        try {
            cameras = getSystemService(CameraManager.class);
            characteristics = cameras.getCameraCharacteristics(selectedId);
            if (!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK).equals(characteristics.get(CameraCharacteristics.LENS_FACING)))
                throw new IllegalArgumentException(I18n.t("Selecciona la cámara trasera que corresponda al perfil."));
            if (!Integer.valueOf(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME).equals(
                characteristics.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE)))
                throw new IllegalArgumentException(I18n.t("La cámara seleccionada no declara reloj REALTIME. No se puede sincronizar con la IMU."));
            StreamConfigurationMap map = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size[] sizes = map == null ? null : map.getOutputSizes(ImageFormat.YUV_420_888);
            if (calibrationMode) {
                Size mode = calibrationSize(sizes);
                width = mode.getWidth();
                height = mode.getHeight();
                Integer orientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION);
                sensorOrientation = orientation == null ? 0 : orientation;
                if (supportsManualFocus()) {
                    Float nearest = characteristics.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
                    if (nearest != null && nearest > 0f) manualFocus = Math.min(1f, nearest);
                }
                calibrationSession = new JSONObject().put("schemaVersion", 1).put("cameraId", selectedId)
                    .put("timestampSource", "REALTIME").put("width", width).put("height", height)
                    .put("sensorOrientation", sensorOrientation).put("requestedFps", wantedRate)
                    .put("requestedFocusDistance", manualFocus < 0 ? JSONObject.NULL : manualFocus)
                    .put("focusDistanceCalibration", characteristics.get(CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION));
                calibration = new CalibrationCapture(calibrationArchive(this), calibrationSession,
                    width, height, handler, error -> abort(I18n.t("Grabación de calibración: ") + error));
            }
            if (sizes == null || !Arrays.asList(sizes).contains(new Size(width, height)))
                throw new IllegalArgumentException(I18n.t("Camera2 no ofrece el modo calibrado ") + width + "×" + height + " YUV.");
            sensors = getSystemService(SensorManager.class);
            Sensor a = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            Sensor g = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
            if (a == null || g == null || !sensors.registerListener(this, a, 5000, handler) ||
                !sensors.registerListener(this, g, 5000, handler))
                throw new IllegalArgumentException(I18n.t("No se pudo abrir el acelerómetro y el giroscopio."));
            reader = ImageReader.newInstance(width, height, ImageFormat.YUV_420_888, calibrationMode ? 5 : 3);
            reader.setOnImageAvailableListener(this::acceptImage, handler);
            openCamera();
        } catch (Exception error) {
            abort(I18n.t("Cámara: ") + error.getMessage());
        }
    }

    private static Size calibrationSize(Size[] sizes) {
        if (sizes != null) {
            List<Size> supported = Arrays.asList(sizes);
            for (Size candidate : new Size[] {new Size(1280, 720), new Size(640, 480), new Size(1920, 1080)})
                if (supported.contains(candidate)) return candidate;
            for (Size mode : sizes)
                if (mode.getWidth() >= 320 && mode.getWidth() <= 1920 && mode.getHeight() >= 240 &&
                    mode.getHeight() <= 1080 && mode.getWidth() % 2 == 0 && mode.getHeight() % 2 == 0) return mode;
        }
        throw new IllegalArgumentException(I18n.t("Camera2 no ofrece un modo YUV apto para OpenVINS."));
    }

    private boolean supportsManualFocus() {
        int[] modes = characteristics.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
        return modes != null && Arrays.stream(modes).anyMatch(mode -> mode == CaptureRequest.CONTROL_AF_MODE_OFF) &&
            characteristics.getAvailableCaptureRequestKeys().contains(CaptureRequest.LENS_FOCUS_DISTANCE);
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
                    if (!stopping) abort(I18n.t("La cámara se desconectó."));
                }
                @Override public void onError(CameraDevice device, int code) {
                    device.close();
                    if (stopping) return;
                    if ((code == ERROR_CAMERA_IN_USE || code == ERROR_MAX_CAMERAS_IN_USE) && ++attempts < 5) {
                        status = I18n.t("Esperando a que la otra aplicación libere la cámara…");
                        handler.postDelayed(TrackingService.this::openCamera, 500);
                    } else abort(I18n.t("Camera2 no pudo abrir la cámara: ") + code);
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
            if (manualFocus >= 0) {
                Float nearest = characteristics.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
                if (!supportsManualFocus() || nearest == null || manualFocus > nearest)
                    throw new IllegalArgumentException(I18n.t("La cámara no admite el enfoque fijo del perfil."));
                request.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF);
                request.set(CaptureRequest.LENS_FOCUS_DISTANCE, manualFocus);
            }
            appliedShareFps = PalmMotion.shareFps;
            configureRate(request, appliedShareFps);
            handRequest = sendHands && !calibrationMode ? request : null;
            List<android.view.Surface> surfaces = Collections.singletonList(reader.getSurface());
            device.createCaptureSession(surfaces, new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession session) {
                    if (stopping) { session.close(); return; }
                    capture = session;
                    try { session.setRepeatingRequest(request.build(), calibrationMode ? calibrationMetadata : sendHands ? handMetadata : null, handler); }
                    catch (Exception error) { abort(I18n.t("No se pudo iniciar la captura: ") + error.getMessage()); }
                }
                @Override public void onConfigureFailed(CameraCaptureSession session) {
                    session.close();
                    if (!stopping) abort(I18n.t("La cámara rechazó la resolución calibrada."));
                }
            }, handler);
        } catch (Exception error) {
            abort(I18n.t("Configuración Camera2: ") + error.getMessage());
        }
    }

    private void configureRate(CaptureRequest.Builder request, int shareFps) {
        int rate = sendHands && !calibrationMode ? Math.max(wantedRate, shareFps) : wantedRate;
        StreamConfigurationMap streams = characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        if (streams != null) {
            long minNs = streams.getOutputMinFrameDuration(ImageFormat.YUV_420_888, new Size(width, height));
            if (minNs > 0) rate = Math.min(rate, (int)Math.round(1e9 / minNs));
        }
        Range<Integer>[] ranges = characteristics.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
        Range<Integer> target = null;
        int best = Integer.MAX_VALUE;
        if (ranges != null) for (Range<Integer> range : ranges) {
            int score = 3 * Math.abs(range.getUpper() - rate) + Math.abs(range.getLower() - rate);
            if (score < best) { best = score; target = range; }
        }
        if (target != null) request.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, target);
        PalmMotion.targetMaxFps = target == null ? 0 : target.getUpper();
    }

    private final CameraCaptureSession.CaptureCallback handMetadata = new CameraCaptureSession.CaptureCallback() {
        @Override public void onCaptureCompleted(CameraCaptureSession session, CaptureRequest request, TotalCaptureResult result) {
            if (!stopping && session == capture && handRequest != null && appliedShareFps != PalmMotion.shareFps) {
                appliedShareFps = PalmMotion.shareFps;
                try {
                    configureRate(handRequest, appliedShareFps);
                    session.setRepeatingRequest(handRequest.build(), this, handler);
                } catch (android.hardware.camera2.CameraAccessException | IllegalArgumentException | IllegalStateException ignored) {
                    Range<Integer> previous = request.get(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE);
                    PalmMotion.targetMaxFps = previous == null ? 0 : previous.getUpper();
                }
            }
            Long timestamp = result.get(CaptureResult.SENSOR_TIMESTAMP);
            Long exposure = result.get(CaptureResult.SENSOR_EXPOSURE_TIME);
            if (timestamp != null) PalmMotion.capture(timestamp, exposure == null ? 0 : exposure);
        }
    };

    private final CameraCaptureSession.CaptureCallback calibrationMetadata = new CameraCaptureSession.CaptureCallback() {
        @Override public void onCaptureCompleted(CameraCaptureSession session, CaptureRequest request, TotalCaptureResult result) {
            if (stopping || savingCalibration) return;
            Integer ois = result.get(CaptureResult.LENS_OPTICAL_STABILIZATION_MODE);
            Integer eis = result.get(CaptureResult.CONTROL_VIDEO_STABILIZATION_MODE);
            if ((ois != null && ois != CaptureResult.LENS_OPTICAL_STABILIZATION_MODE_OFF) ||
                (eis != null && eis != CaptureResult.CONTROL_VIDEO_STABILIZATION_MODE_OFF)) {
                abort(I18n.t("La cámara mantuvo la estabilización activa. Revisa el ID de cámara."));
                return;
            }
            if (Build.VERSION.SDK_INT >= 29) {
                String physicalId = result.get(CaptureResult.LOGICAL_MULTI_CAMERA_ACTIVE_PHYSICAL_ID);
                if (physicalId != null) activePhysicalIds.add(physicalId);
            }
            if (activePhysicalIds.size() > 1) {
                abort(I18n.t("La cámara cambió de lente durante la captura. Selecciona una sola lente."));
                return;
            }
            calibration.metadata(result);
        }
    };

    private void acceptImage(ImageReader source) {
        if (stopping) return;
        try (Image image = calibrationMode ? source.acquireNextImage() : source.acquireLatestImage()) {
            if (image == null) return;
            if (calibrationMode && savingCalibration) return;
            long timestamp = image.getTimestamp();
            long age = SystemClock.elapsedRealtimeNanos() - timestamp;
            if (diagnostic != null) diagnostic.image(timestamp, age);
            if (age < -5_000_000L || age > MAX_AGE_NS) return;
            if (!image.getCropRect().equals(new Rect(0, 0, width, height)))
                throw new IllegalStateException(I18n.t("Camera2 cambió el recorte del perfil calibrado."));
            WebSocket output = liveSocket;
            boolean color = sendHands && output != null && output.queueSize() < 96000 &&
                timestamp - lastOptionalCapture >= 1_000_000_000L / PalmMotion.shareFps - 1_000_000L;
            int lumaLength = width * height;
            byte[] pixels = new byte[color ? lumaLength * 3 / 2 : lumaLength];
            Image.Plane[] planes = image.getPlanes();
            copyPlane(planes[0], width, height, pixels, 0, 1);
            if (calibrationMode) {
                calibration.image(timestamp, pixels);
                showCalibrationProgress(timestamp, pixels);
                return;
            }
            if (color) {
                copyPlane(planes[2], width / 2, height / 2, pixels, lumaLength, 2);
                copyPlane(planes[1], width / 2, height / 2, pixels, lumaLength + 1, 2);
                lastOptionalCapture = timestamp;
            }
            synchronized (queue) {
                if (pending != null && diagnostic != null) diagnostic.replaced();
                pending = new Frame(timestamp, pixels, color);
                if (color) latestColor = pending;
                queue.notifyAll();
            }
        } catch (RuntimeException error) {
            abort(I18n.t("Fotograma Camera2: ") + error.getMessage());
        }
    }

    private void showCalibrationProgress(long timestamp, byte[] pixels) {
        if (timestamp - lastPreview >= 250_000_000L) {
            lastPreview = timestamp;
            int step = Math.max(1, (width + 319) / 320);
            int previewWidth = width / step, previewHeight = height / step;
            int[] colors = new int[previewWidth * previewHeight];
            for (int y = 0; y < previewHeight; y++) for (int x = 0; x < previewWidth; x++) {
                int grey = pixels[y * step * width + x * step] & 255;
                colors[y * previewWidth + x] = 0xff000000 | (grey * 0x010101);
            }
            Bitmap raw = Bitmap.createBitmap(colors, previewWidth, previewHeight, Bitmap.Config.ARGB_8888);
            Display display = getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
            int rotation = display == null ? 0 : display.getRotation() * 90;
            Matrix upright = new Matrix();
            upright.setRotate(sensorOrientation - rotation);
            calibrationPreview = Bitmap.createBitmap(raw, 0, 0, previewWidth, previewHeight, upright, false);
        }
        if (calibration.frameCount() == 0) return;
        if (calibrationDeadline == 0) {
            calibrationDeadline = SystemClock.elapsedRealtimeNanos() + CALIBRATION_SECONDS * 1_000_000_000L;
            handler.postDelayed(this::finishCalibration, CALIBRATION_SECONDS * 1000L);
        }
        if (timestamp - lastCalibrationStatus >= 450_000_000L) {
            lastCalibrationStatus = timestamp;
            long seconds = Math.max(0, (calibrationDeadline - SystemClock.elapsedRealtimeNanos() + 999_999_999L) / 1_000_000_000L);
            status = String.format(Locale.ROOT, I18n.t("Grabando calibración · %d s · %d×%d · %d fotogramas"),
                seconds, width, height, calibration.frameCount());
        }
    }

    private void finishCalibration() {
        if (stopping || savingCalibration) return;
        if (calibration == null) { abort(I18n.t("La captura se detuvo antes de que la cámara estuviera lista.")); return; }
        savingCalibration = true;
        status = I18n.t("Guardando el ZIP de calibración…");
        // Keep accepting raw IMU events while the last exposure gets behind both sensor streams.
        handler.postDelayed(() -> {
            if (stopping) return;
            try {
                calibrationSession.put("activePhysicalIds", new JSONArray(activePhysicalIds));
            } catch (Exception error) {
                abort(I18n.t("No se pudo registrar la lente de calibración."));
                return;
            }
            calibration.finish(true, error -> {
                if (error != null) abort(I18n.t("Grabación de calibración: ") + error);
                else {
                    preserveStatus = true;
                    status = I18n.t("Captura guardada. Ya puedes guardar una copia del ZIP.");
                    stopSelf();
                }
            });
        }, 200);
    }

    static void copyPlane(Image.Plane plane, int width, int height, byte[] target, int base, int step) {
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
        boolean isGyroscope = event.sensor.getType() == Sensor.TYPE_GYROSCOPE;
        if (diagnostic != null) diagnostic.sensor(isGyroscope, event.timestamp);
        if (calibrationMode) {
            calibration.sample(isGyroscope, event.timestamp, x, y, z);
            return;
        }
        Motion value = new Motion(event.timestamp, x, y, z);
        if (isGyroscope) {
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
        preserveStatus = true;
        status = message;
        if (diagnostic != null) diagnostic.finish(message);
        stopSelf();
    }

    @Override public void onDestroy() {
        stopping = true;
        if (diagnostic != null) {
            diagnostic.finish(I18n.t("Prueba local detenida."));
            diagnosing = false;
        }
        synchronized (queue) { queue.notifyAll(); }
        if (wake != null && wake.isHeld()) wake.release();
        if (handler != null) handler.post(() -> {
            if (ar != null) {
                try { ar.close(); } catch (RuntimeException ignored) { }
                PalmMotion.clearFrames();
                PalmMotion.resetCapture();
            }
            if (calibration != null) calibration.finish(false, ignored -> {});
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
        if (calibrationMode) {
            calibrating = false;
            calibrationPreview = null;
        } else {
            trackingActive = false;
            usingArCore = false;
        }
        if (!preserveStatus) status = "Seguimiento detenido.";
        super.onDestroy();
    }
}
