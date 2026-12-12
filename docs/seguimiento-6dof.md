# AuraVR VIO en Android y SteamVR

[← Portada de AuraVR](../README.md) · [Preparar el teléfono](../android/README.md#preparar-el-teléfono) · [Prueba de movimiento](#prueba-física-en-el-poco)

El componente Android usa **OpenVINS**, un estimador visual-inercial. Camera2 aporta imágenes de la habitación y Android aporta las muestras del giroscopio y el acelerómetro. El estimador usa rasgos naturales para actualizar la pose en metros. La escala exige calibración, inicialización y movimiento suficiente para observar los acelerómetros. Los límites prácticos incluyen la deriva de posición durante rutas largas, la pérdida de rasgos con poca luz o desenfoque y las condiciones de reinicialización del filtro. [OpenVINS Mobile](https://github.com/goldbattle/open_vins_mobile) · [Calibración de OpenVINS](https://docs.openvins.com/gs-calibration.html)

El APK usa Android NDK y las dependencias C++ de OpenVINS Mobile. OpenVINS y la aplicación en la que se integra se distribuyen bajo GPLv3. El servidor Windows sigue siendo un proceso separado y recibe paquetes por WebSocket. El APK, su código fuente correspondiente y las dependencias fijadas deben mantenerse juntos al preparar una distribución. [Licencia de OpenVINS Mobile](https://github.com/goldbattle/open_vins_mobile/blob/restructure/LICENSE)

## Compilación e instalación

1. Compila Windows con `./build.ps1`. Para el componente Android, consulta las herramientas y el comando en [android/README.md](../android/README.md). Las dos aplicaciones se instalan por separado.
2. Instala el APK abriéndolo desde el teléfono. Conecta la PC y el móvil a la misma red e inicia el servidor en modo SteamVR. Pulsa **Escanear QR de la PC** en Android y apunta al código de Windows. El visor se abre en la app. Usa Atrás para volver a los ajustes de seguimiento. También puedes pegar el enlace completo de **Copiar URL** en Android. Vuelve a escanear el QR si reinicias el servidor.
3. En AuraVR VIO, concede el permiso de cámara, elige la lente y carga la calibración cámara–IMU de esa unidad. Como opción puedes conectar **Cable USB (ADB)** con Depuración USB autorizada y seleccionar USB en Android. El puerto predeterminado del túnel coincide con `adb reverse tcp:8080 tcp:8080`. [ADB](https://developer.android.com/tools/adb)
4. Con el teléfono ya montado en el Shinecon, mide el vector desde el centro óptico de la cámara hasta el punto medio entre los ojos. Introdúcelo con los ejes cámara derecha, arriba y hacia tu cara. Ajusta la rotación del montaje si el eje de la cámara queda girado respecto al visor. Esta medición del soporte es independiente de la calibración interna de cámara e IMU.
5. En Windows activa **Seguimiento posicional (6DoF)** dentro de **SteamVR y Registro**. Inicia el seguimiento en Android. Pulsa **Abrir visor** para ver el juego dentro de la app o ábrelo en Chrome. Recentra con el botón del visor o `Ctrl+Alt+R` cuando VIO informe seguimiento. Para usar las manos, habilita las imágenes compartidas en Android y **Permitir mandos por cámara** en Windows, y activa los mandos en el visor móvil.

## Calibración y diagnóstico

Usa un perfil medido para el ID físico de cámara, la resolución, el recorte y la orientación de captura de la unidad. El perfil incluye intrínsecos, distorsión, transformación cámara–IMU, desfase de captura y parámetros del ruido de la IMU. Verifica que Camera2 y SensorManager tengan una base de tiempo comparable. El perfil de un Pixel u otro modelo es insuficiente para calibrar un POCO. La medición del montaje y el uso de VIO en juego requieren solamente la cámara y la IMU. Obtener un perfil cámara–IMU desde cero puede requerir una sesión offline de calibración. [Calibración cámara–IMU](https://docs.openvins.com/gs-calibration.html) · [Reloj de Camera2](https://developer.android.com/reference/android/hardware/camera2/CameraMetadata#SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME)

**El POCO X6 Pro requiere verificación en la unidad física.** Comprueba que la lente pueda entregar la resolución calibrada, que Camera2 exponga el reloj requerido y que las muestras de IMU lleguen con cadencia suficiente. La configuración inicial de una cámara es un punto de partida para medir carga, cadencia y temperatura con manos y streaming activos.

## Pose, manos y temporización

Una sola captura alimenta dos recorridos. Al activar la cámara compartida, Windows usa la hora del fotograma para colocar la cabeza y cada mano en el mismo espacio de SteamVR.

```mermaid
flowchart TD
    cam["Cámara trasera"] --> vio["OpenVINS"]
    imu["Giroscopio y acelerómetro"] --> vio
    cam --> hands["MediaPipe · dedos y gestos"]
    vio --> pose["Pose de cámara en el instante de captura"]
    pose --> eyes["Aplicar la distancia de la cámara a los ojos"]
    pose --> sync["Situar cada mano en ese mismo instante"]
    hands --> sync
    eyes --> hmd["SteamVR · visor"]
    sync --> controllers["SteamVR · mandos"]
```

- Android captura una vez y alimenta OpenVINS. Al activar los mandos nativos, la imagen que recibe MediaPipe procede de esa misma captura. El flujo de juego de SteamVR sigue por su WebSocket de vídeo y audio habitual.
- En Wi-Fi, el QR comparte una clave temporal y la huella TLS del servidor. Android publica por WSS y Windows solo devuelve los fotogramas de manos al visor autenticado en la misma dirección de red que el Android. El modo USB mantiene el túnel local.
- La pose de cámara cruza a Windows como posición XYZ, cuaternión XYZW, sello de captura monótono Android, edad de muestra y calibración del montaje. Windows expresa la pose en el espacio de seguimiento, compone `T_seguimiento_ojos = T_seguimiento_cámara × T_cámara_ojos` y publica las velocidades derivadas de las muestras. El IPC nativo de OpenVR mantiene sus campos de pose y cinemática.
- Cada mano conserva el sello de la imagen que procesó MediaPipe. Windows busca la pose de esa cámara para el mismo fotograma, aplica `T_seguimiento_mano = T_seguimiento_cámara × T_cámara_mano` y conserva estados de botones independientes. La profundidad de la mano sigue dependiendo de los landmarks y la geometría monocular. VIO estabiliza el marco de referencia de la cámara.
- La pérdida de VIO se informa como tal. Se conserva la última posición publicada y se usa la orientación rotacional disponible. El servidor usa la cadencia del proveedor y el orden de captura para manejar la recuperación. Las épocas del reloj Android y el reloj del navegador son independientes.
- El interruptor de Windows permite apagar el seguimiento posicional durante la sesión. El servidor cierra el flujo de OpenVINS, libera los gestos de los mandos asociados y vuelve al seguimiento rotacional. El vídeo continúa. Para retomar 6DoF, vuelve a activarlo en Windows y pulsa **Iniciar seguimiento** en Android.

## Prueba física en el POCO

1. Con un espacio iluminado y objetos con textura, inicia el servicio. Para probar Wi-Fi, desconecta el cable antes de vincular y comprueba que aparezca **Wi-Fi** en el estado de seguimiento. Registra el modelo, la versión de Android, la lente y el perfil cargado. Confirma que el estado pasa de inicialización a seguimiento.
2. Recentra, gira a ambos lados y vuelve al punto de inicio. Repite con inclinación, agachándote, con un paso lateral y hacia delante y atrás. Usa distancias medidas para estimar error de escala y deriva al volver. El estado de seguimiento debe acompañar a las poses de SteamVR.
3. Con manos activas y vídeo en reproducción, deja una mano quieta respecto a la habitación mientras mueves la cabeza. Repite con ambos lados, cruce, oclusión individual y gestos independientes. Anota si una pose salta o gira con la cámara y la cadencia de capturas que muestra el diagnóstico.
4. Oculta la cámara brevemente y recupera una escena con textura. Registra la indicación de pérdida, el tiempo de recuperación y el salto de posición al retomar. Comprueba que la orientación sigue disponible en el visor.
5. Mantén el streaming y el seguimiento activos al menos 10 minutos. Registra cadencia, pérdidas, temperatura y batería al principio y al final. Repite con manos desactivadas y activadas para comparar el coste del flujo de imágenes al visor.

La evaluación de dos cámaras sigue en el [informe estéreo del POCO X6 Pro](estereo-poco-x6-pro.md).
