# Viabilidad futura de visión estéreo en el POCO X6 Pro

[← Portada de AuraVR](../README.md) · [Seguimiento actual con una cámara](seguimiento-6dof.md) · [Comprobación en el teléfono](#comprobación-pasiva-en-el-teléfono)

La cámara principal de 64 MP y la ultra gran angular de 8 MP forman un par candidato. Xiaomi anuncia 120° para la ultra gran angular, además de una tercera cámara macro de 2 MP. Los modos de grabación de la ficha, entre ellos 4K a 24/30 FPS y 1080p a 30/60 FPS, describen el producto. El acceso simultáneo de terceros, las resoluciones, la cadencia conjunta y el campo de visión entregado a Camera2 quedan pendientes de medir en la unidad y la versión de HyperOS del usuario. [Ficha del POCO X6 Pro](https://www.mi.com/global/product/poco-x6-pro/specs/)

> [!NOTE]
> **Estado del proyecto: investigación.** AuraVR usa una cámara trasera para seguir las manos. Antes de añadir una segunda, hay que comprobar en el POCO si Camera2 entrega ambas imágenes a la vez, con qué desfase y si la profundidad mejora lo suficiente para justificar el consumo durante una partida.

## Qué puede comprobarse en Android

| Pregunta | Evidencia que debe devolver el dispositivo |
| --- | --- |
| ¿Se pueden abrir dos dispositivos públicos? | Desde API 30, `CameraManager.getConcurrentCameraIds()` enumera conjuntos de IDs públicos aptos para concurrencia. Los IDs de las dos ópticas deben aparecer juntos en un conjunto. Un conjunto principal+frontal no responde por la principal+ultra gran angular. [CameraManager](https://developer.android.com/reference/android/hardware/camera2/CameraManager#getConcurrentCameraIds()) |
| ¿Pueden entregar las dos ópticas mediante un solo dispositivo lógico? | Buscar `REQUEST_AVAILABLE_CAPABILITIES_LOGICAL_MULTI_CAMERA` y `getPhysicalCameraIds()`. Dos ópticas del mismo grupo son candidatas a una sesión lógica con salidas asignadas mediante `OutputConfiguration.setPhysicalCameraId()`. Desde API 29, el agrupamiento por sí solo es insuficiente para garantizar una combinación de streams físicos. [CameraMetadata](https://developer.android.com/reference/android/hardware/camera2/CameraMetadata#REQUEST_AVAILABLE_CAPABILITIES_LOGICAL_MULTI_CAMERA) [Guía de multicámara](https://developer.android.com/media/camera/camera2/multi-camera) |
| ¿Qué resoluciones y FPS admite el par? | Registrar tamaños `YUV_420_888`, duración mínima por tamaño, rangos `CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES` y combinaciones concurrentes obligatorias. Las cifras por cámara acotan el ensayo. La configuración concreta se consulta con `isConcurrentSessionConfigurationSupported()` para dos dispositivos públicos o, cuando está disponible, con `CameraDevice.isSessionConfigurationSupported()` para una sesión lógica. La cadencia efectiva se mide con los timestamps de las imágenes entregadas. [StreamConfigurationMap](https://developer.android.com/reference/android/hardware/camera2/params/StreamConfigurationMap) [CameraManager](https://developer.android.com/reference/android/hardware/camera2/CameraManager) [CameraDevice](https://developer.android.com/reference/android/hardware/camera2/CameraDevice) |
| ¿Se pueden emparejar las exposiciones? | Registrar `LOGICAL_MULTI_CAMERA_SENSOR_SYNC_TYPE`, además de `SENSOR_INFO_TIMESTAMP_SOURCE` por ID. El primero distingue sincronización calibrada o aproximada de las ópticas de una cámara lógica. El segundo indica si los tiempos comparten la base de `elapsedRealtimeNanos()` o son de comparabilidad limitada. Dos imágenes de la misma solicitud lógica pueden compartir timestamp aunque sus exposiciones empiecen en instantes distintos. [CameraCharacteristics](https://developer.android.com/reference/android/hardware/camera2/CameraCharacteristics#LOGICAL_MULTI_CAMERA_SENSOR_SYNC_TYPE) [CameraMetadata](https://developer.android.com/reference/android/hardware/camera2/CameraMetadata#SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME) |
| ¿Hay geometría suficiente? | Obtener `LENS_INTRINSIC_CALIBRATION`, `LENS_DISTORTION`, `LENS_POSE_ROTATION`, `LENS_POSE_TRANSLATION` y `LENS_POSE_REFERENCE`, además de orientación, tamaño de sensor, región activa y focales disponibles. La referencia puede ser la óptica principal, el giroscopio o indefinida. Calcular la distancia entre centros solo después de expresar ambos centros en el mismo marco. Una traslación cero con referencia indefinida carece de valor métrico. [CameraCharacteristics](https://developer.android.com/reference/android/hardware/camera2/CameraCharacteristics#LENS_POSE_TRANSLATION) |

Un conjunto vacío de `getConcurrentCameraIds()` descarta la vía pública anunciada por ese firmware. Las ópticas que existen únicamente como cámaras físicas de un dispositivo lógico quedan fuera de esa consulta. El inventario de la cámara lógica sigue siendo pertinente. [CameraManager](https://developer.android.com/reference/android/hardware/camera2/CameraManager#getConcurrentCameraIds())

Identifica las dos ópticas por la orientación trasera, la focal, el tamaño de sensor y el campo de visión efectivo. En una prueba futura, confirma también qué imagen entrega cada ID con el visor montado. El ID y la configuración de recorte se deben registrar junto a cada calibración. [CameraMetadata](https://developer.android.com/reference/android/hardware/camera2/CameraMetadata#REQUEST_AVAILABLE_CAPABILITIES_LOGICAL_MULTI_CAMERA)

## Comprobación pasiva en el teléfono

1. Activa **Depuración USB**, conecta el teléfono y autoriza el ordenador. Con las [Platform-Tools](https://developer.android.com/tools/releases/platform-tools) en el `PATH`, ejecuta esto en PowerShell. [Guía de ADB](https://developer.android.com/tools/adb)

   ```powershell
   adb -d get-state
   adb -d shell getprop ro.product.model
   adb -d shell getprop ro.build.version.sdk
   adb -d shell getprop ro.build.version.incremental
   adb -d shell dumpsys media.camera | Set-Content -Encoding utf8 .\poco-camera2.txt
   ```

2. El volcado es un primer inventario local. Su contenido depende de Android y del proveedor. Si falta un campo, déjalo como **sin dato**. Antes de compartirlo, conserva solo modelo, versión y datos de Camera2 pertinentes. La comprobación más precisa es llamar a las API públicas desde una aplicación Android con permiso de cámara. [Referencia de dumpsys](https://developer.android.com/tools/dumpsys)

3. Para una sonda de metadatos, ejecuta esta función Kotlin en una actividad tras conceder `android.permission.CAMERA`. Usa SDK de compilación 30 o superior y Android 9 o superior. Muestra el texto devuelto en pantalla o compártelo como texto. La función consulta metadatos sin abrir un dispositivo de cámara ni iniciar una sesión de captura. [CameraManager](https://developer.android.com/reference/android/hardware/camera2/CameraManager)

   ```kotlin
   import android.content.Context
   import android.graphics.ImageFormat
   import android.hardware.camera2.CameraCharacteristics as C
   import android.hardware.camera2.CameraManager
   import android.hardware.camera2.CameraMetadata as M
   import android.os.Build

   fun Context.inspectCamera2(): String = buildString {
       val manager = requireNotNull(getSystemService(CameraManager::class.java))
       val publicIds = manager.cameraIdList
       val publicCameras = publicIds.associateWith { manager.getCameraCharacteristics(it) }
       val physicalIds = publicCameras.values.flatMap { it.physicalCameraIds }
       appendLine("${Build.MODEL} / API ${Build.VERSION.SDK_INT} / ${Build.VERSION.INCREMENTAL}")
       appendLine("IDs públicos: ${publicIds.contentToString()}")
       if (Build.VERSION.SDK_INT >= 30) {
           appendLine("Conjuntos concurrentes: ${manager.concurrentCameraIds}")
       }
       (publicIds.asList() + physicalIds).distinct().forEach { id ->
           val c = publicCameras[id] ?: runCatching { manager.getCameraCharacteristics(id) }
               .getOrElse {
                   appendLine("ID $id / metadatos inaccesibles (${it.javaClass.simpleName})")
                   return@forEach
               }
           val capabilities = c[C.REQUEST_AVAILABLE_CAPABILITIES]
           appendLine("ID $id / orientación ${c[C.LENS_FACING]} / sensor ${c[C.SENSOR_ORIENTATION]}°")
           appendLine("  lógica: ${capabilities?.contains(M.REQUEST_AVAILABLE_CAPABILITIES_LOGICAL_MULTI_CAMERA)}")
           appendLine("  físicas: ${c.physicalCameraIds} / sync: ${c[C.LOGICAL_MULTI_CAMERA_SENSOR_SYNC_TYPE]}")
           appendLine("  timestamp: ${c[C.SENSOR_INFO_TIMESTAMP_SOURCE]} / referencia: ${c[C.LENS_POSE_REFERENCE]}")
           appendLine("  K: ${c[C.LENS_INTRINSIC_CALIBRATION]?.contentToString()}")
           appendLine("  distorsión: ${c[C.LENS_DISTORTION]?.contentToString()}")
           appendLine("  rotación: ${c[C.LENS_POSE_ROTATION]?.contentToString()}")
           appendLine("  centro óptico (m): ${c[C.LENS_POSE_TRANSLATION]?.contentToString()}")
           appendLine("  focales (mm): ${c[C.LENS_INFO_AVAILABLE_FOCAL_LENGTHS]?.contentToString()}")
           appendLine("  tamaño sensor (mm): ${c[C.SENSOR_INFO_PHYSICAL_SIZE]}")
           appendLine("  región activa: ${c[C.SENSOR_INFO_ACTIVE_ARRAY_SIZE]} / previa: ${c[C.SENSOR_INFO_PRE_CORRECTION_ACTIVE_ARRAY_SIZE]}")
           appendLine("  rangos FPS AE: ${c[C.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES]?.contentToString()}")
           if (Build.VERSION.SDK_INT >= 30 && id in publicCameras) {
               c[C.SCALER_MANDATORY_CONCURRENT_STREAM_COMBINATIONS]?.forEach { combination ->
                   val formats = combination.streamsInformation.joinToString { stream ->
                       "${stream.format}: ${stream.availableSizes}"
                   }
                   appendLine("  combinación concurrente obligatoria: $formats")
               }
           }
           val streams = c[C.SCALER_STREAM_CONFIGURATION_MAP]
           streams?.getOutputSizes(ImageFormat.YUV_420_888)?.forEach { size ->
               val duration = streams.getOutputMinFrameDuration(ImageFormat.YUV_420_888, size)
               appendLine("  YUV $size / mínimo (ns): $duration")
           }
       }
   }
   ```

   Los valores de sincronización de cámara lógica son `0` aproximada y `1` calibrada. La fuente del reloj es `0` desconocida y `1` de tiempo real. Son dos enumeraciones separadas. Un dato `null`, un permiso denegado o un ID inaccesible se debe conservar como incertidumbre. [CameraMetadata](https://developer.android.com/reference/android/hardware/camera2/CameraMetadata)

## Qué habría que demostrar antes de añadir estéreo

- **Calibración y solapamiento.** Para los tamaños, recortes, estabilización y orientación reales de las salidas, contrastar los intrínsecos y extrínsecos con un tablero calibrado en el área común. Medir error de reproyección, distancia entre centros y error epipolar en centro y bordes. Comprobar que las dos lentes siguen despejadas con el teléfono colocado en el Shinecon. La cobertura útil se limita al solapamiento de las imágenes y a las partes de la mano visibles en ambas. La corrección óptica se aplica en el espacio de píxeles de cada salida antes de triangular. [CameraCharacteristics](https://developer.android.com/reference/android/hardware/camera2/CameraCharacteristics#LENS_INTRINSIC_CALIBRATION)
- **Tiempo.** En una futura prueba de captura, usar una referencia visual rápida común y registrar `SENSOR_TIMESTAMP`, exposición, desfase entre cámaras y `SENSOR_ROLLING_SHUTTER_SKEW` cuando estén disponibles. Medir pérdidas y desfase con la mano quieta y en movimiento. Un objetivo que se mueve a 1 m/s recorre 5 mm en 5 ms. El error puede ser relevante frente al pequeño brazo de palanca del par. [CaptureResult](https://developer.android.com/reference/android/hardware/camera2/CaptureResult#SENSOR_TIMESTAMP)
- **Precisión.** En un par rectificado, `z ≈ f·B/d` y `σz ≈ z²·σd/(f·B)`. Con **valores ilustrativos**, una focal rectificada de 450 px, un baseline de 15 mm y 1 px de error en la disparidad dan incertidumbres aproximadas de 1,3 cm a 30 cm, 5,3 cm a 60 cm y 14,8 cm a 1 m. La estimación omite otros errores de calibración, movimiento, distorsión y landmarks. Para decidir, medir contra distancias conocidas y comparar error mediano, p95, disponibilidad y retraso frente al modo monocular.
- **Carga sostenida.** En esa fase futura, comparar sesiones monocular y estéreo a lo largo de una partida representativa, con el mismo brillo, vídeo, escena y condiciones de carga. Registrar FPS efectivos, tiempo entre captura y pose, CPU, GPU, caídas de seguimiento, batería y cambios de `PowerManager.getCurrentThermalStatus()`. Reportar mediana y p95 y anotar el momento en que cae la cadencia, si ocurre. [PowerManager](https://developer.android.com/reference/android/os/PowerManager#getCurrentThermalStatus())

## Arquitectura prevista

El propietario de la cámara permanece en Android. La sesión entrega imágenes con identidad de cámara, timestamp, metadatos de calibración y transformación de recorte. Una entrada con una sola cámara permite que MediaPipe trabaje sobre la misma imagen que el proveedor 6DoF. Si el proveedor es ARCore, `Frame.acquireCameraImage()` permite leer su imagen CPU. `SharedCamera` permite compartir una cámara entre Camera2 y ARCore con restricciones y requiere una prueba independiente para cualquier configuración adicional. [Frame de ARCore](https://developers.google.com/ar/reference/java/com/google/ar/core/Frame#acquireCameraImage()) [SharedCamera](https://developers.google.com/ar/reference/java/com/google/ar/core/SharedCamera)

La disponibilidad de ARCore Depth se consulta para cada sesión mediante `Session.isDepthModeSupported()`. Una futura evaluación de mapas de profundidad tendría que comprobar resolución, timestamp, confianza y cobertura sobre dedos en movimiento. La API puede entregar temporalmente un mapa de un fotograma anterior cuando falta uno actualizado. [Session de ARCore](https://developers.google.com/ar/reference/java/com/google/ar/core/Session#isDepthModeSupported(com.google.ar.core.Config.DepthMode)) [Frame de ARCore](https://developers.google.com/ar/reference/java/com/google/ar/core/Frame#acquireDepthImage16Bits())

En el futuro, un proveedor alternativo de imágenes puede entregar pares con la exposición alineada. MediaPipe produciría 21 observaciones por mano y cámara. Un estimador de profundidad seleccionaría el modo monocular o estéreo por mano. El futuro modo estéreo comprobaría correspondencias de identidad y dedo con geometría epipolar, triangulación de rayos y error de reproyección. La estimación monocular seguiría disponible al ocultarse una mano en una sola vista o salir del área común.

Cada pose de mano conservaría su identidad, timestamp, fuente de profundidad y calidad. La pose 6DoF del proveedor se interpola al instante de captura para llevarla al mismo espacio que el visor. En notación `T_A_B` para «transforma de B a A», `T_seguimiento_cámara · T_cámara_mano` sitúa la mano y `T_seguimiento_cámara · T_cámara_ojos` sitúa el punto medio entre los ojos con su calibración propia. Windows y el controlador de SteamVR consumen esas poses normalizadas en metros y cuaterniones. El streaming de vídeo y audio conserva su propio flujo.
