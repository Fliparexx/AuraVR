# AuraVR 2K para Android

[← Portada de AuraVR](../README.md) · [Configurar el teléfono](#preparar-el-teléfono) · [Probar las manos](#probar-movimientos-rápidos-con-la-cámara-compartida)

| En la PC | En el teléfono | Dentro del visor |
| --- | --- | --- |
| Inicia el servidor y elige **QR para Android**. | Abre AuraVR, pulsa **Escanear QR de la PC** y apunta al monitor. | Pulsa **Entrar en VR** y coloca el teléfono en horizontal. |

Si es tu primera instalación, descarga el **APK ARM64** y el **ZIP para Windows x64**. [Descargas oficiales](https://github.com/Fliparexx/AuraVR/releases/latest)

**Visor** reúne la conexión por Wi-Fi o USB y el visor integrado. **Seguimiento 6DoF** permite elegir entre dos motores que aprovechan la cámara trasera y los sensores del teléfono. El juego y SteamVR siguen ejecutándose en la PC. Deja apagado el seguimiento corporal por webcam para usar el seguimiento del teléfono.

### Usar ARCore en un teléfono compatible

1. Abre **Seguimiento 6DoF** y espera la comprobación. Si aparece disponible, elige **ARCore**. Si Google lo solicita, instala o actualiza **Google Play Services para RA**. No necesitas imprimir un patrón ni importar archivos IMU. [Lista de dispositivos de Google](https://developers.google.com/ar/devices)
2. Para probar sin PC, pulsa **Probar seguimiento en este teléfono** e inicia la prueba. Apunta la cámara a una habitación iluminada con detalles y mueve el teléfono lentamente. Pulsa **Poner a cero**, desplázalo 30 cm y vuelve al inicio. Si tapas la cámara, la posición debe dejar de estar disponible hasta recuperar el seguimiento. Termina la prueba.
3. Para jugar, activa **SteamVR** y **Seguimiento posicional (6DoF)** en Windows. Escanea el QR de Android en **Visor**. Si se abre el juego, vuelve a **Seguimiento 6DoF** sin cerrar el servidor.
4. Si conoces el desplazamiento entre la cámara y los ojos, introdúcelo en **Montaje del teléfono en el visor**. Los campos vacíos se interpretan como cero en ARCore. Esto mide el desplazamiento de la cámara, con posible error al girar si está lejos del centro de los ojos.
5. Si quieres usar las manos, activa **Compartir cámara con los mandos** antes de iniciar y permite los mandos por cámara en Windows. Pulsa **Iniciar seguimiento**, espera **6DoF activo**, abre el visor y recentra. Activa los mandos en el visor. La misma sesión alimenta ambas funciones. Solo se envían imágenes de la cámara a la PC al compartirla. ARCore no mide la profundidad de los dedos.

Si el dispositivo es incompatible o no se puede comprobar, el visor sigue disponible. Puedes volver a comprobar ARCore o elegir OpenVINS si tienes un perfil. Los perfiles importados se conservan.

## Preparar el teléfono

Los siguientes pasos de calibración son exclusivos de **OpenVINS**.

1. Instala el APK y conecta la PC y el teléfono a la misma red. Inicia el servidor de Windows y elige **QR para Android**. En AuraVR Android pulsa **Escanear QR de la PC**, permite la cámara y apunta al código. Se abre el visor integrado. Pulsa **Entrar en VR**. El escáner también reconoce el QR HTTPS de Windows v0.4.0. Si recibiste el enlace de **Copiar URL**, puedes pegarlo en la app. El visor funciona también con el seguimiento posicional desactivado.
2. Abre AuraVR VIO. Consulta **Diagnóstico de cámaras** y elige el ID de la lente que usaste para la calibración. La lente debe ofrecer la resolución YUV del perfil y reloj `REALTIME` para compartir la base de tiempo con la IMU. Un primer ensayo razonable es **640 × 480 a 30 FPS** si el perfil medido y Camera2 admiten ese modo.
3. Importa el archivo cámara–IMU y el archivo IMU. El primero debe contener `cam0`, modelo pinhole, cuatro intrínsecos, cuatro coeficientes `radtan` o `equidistant`, resolución, `timeshift_cam_imu` y transformación rígida `T_cam_imu` o `T_imu_cam`. El segundo usa el esquema OpenVINS con `imu0`, las cuatro densidades de ruido y caminata aleatoria, y las matrices `Tw`, `Ta`, `R_IMUtoACC`, `R_IMUtoGYRO` y `Tg`. Usa el ejemplo como esquema y rellena los valores de tu propia calibración. [Calibración de OpenVINS](https://docs.openvins.com/gs-calibration.html) · [Esquema IMU upstream](https://github.com/goldbattle/open_vins_mobile/blob/f0c465695c67c0eac786f4edf83a68109a6a58a9/app_device/config/kalibr_imu_chain.yaml)
4. Introduce el desplazamiento cámara–ojos de tu montaje en centímetros, con +X hacia la derecha, +Y arriba y +Z hacia tus ojos. Añade el giro del montaje si hace falta. Para jugar con las manos, activa **Compartir fotogramas calibrados con los mandos** y habilita los mandos en Windows.
5. En Windows elige SteamVR y activa **Seguimiento posicional (6DoF)**. En Android pulsa **Iniciar seguimiento** y déjalo inicializar frente a una escena con textura. Abre el visor integrado y pulsa **Recentrar** una vez adquirida la posición.

Puedes usar **Cable USB (ADB)** de forma opcional. Activa el túnel en Windows y selecciona USB en AuraVR VIO. Si lo haces desde terminal, el puerto predeterminado se reenvía con `adb reverse tcp:8080 tcp:8080`.

Por Wi-Fi, vuelve a escanear el QR después de reiniciar el servidor. El visor, el modelo de manos y sus ajustes vienen dentro del APK. Android comprueba la huella del certificado de Windows y transmite los datos por la conexión nativa. Si la app pide actualizar Android System WebView, instálalo desde Google Play y vuelve a abrir el visor. Para entrar desde un navegador independiente, Windows ofrece **QR para el navegador**.

La calibración cámara–IMU es un paso previo y distinto de medir el montaje. El seguimiento durante el juego usa rasgos naturales. La adquisición inicial, la deriva y la temperatura deben medirse en el POCO con la calibración real. Consulta la [prueba física de cabeza, manos y vídeo](../docs/seguimiento-6dof.md).

## Grabar para calibrar la cámara y la IMU

### Comprobar el seguimiento con el perfil ya importado

Abre **Seguimiento 6DoF → Probar seguimiento en este teléfono → Iniciar prueba**. Puedes apagar la PC. Apoya el móvil con la cámara mirando una escena iluminada con detalles, mantenlo quieto un momento y haz un movimiento corto. Cuando se habilite **Poner a cero**, púlsalo, desliza el teléfono 30 cm, vuelve a la marca inicial y gíralo en el sitio. El valor grande mide la distancia recta desde la marca. X, Y y Z muestran el desplazamiento en los ejes locales del mundo de seguimiento.

Pulsa **Terminar prueba → Guardar informe sin imágenes**. El informe incluye sensores, antigüedad de las imágenes y cambios de estado. Si la posición sigue sin inicializar, también puedes guardar ese resultado. Si el desplazamiento local funciona y el salto aparece en SteamVR, compara después una sesión conectada con el mismo perfil y montaje.

Para comparar los mandos, abre **Mandos por cámara** en el visor, despliega su diagnóstico y comprueba primero el modo de cámara del visor y luego el de cámara compartida de OpenVINS. Con cada mano, acércala, estira el brazo, sácala del encuadre, pulsa **Marcar regreso** e introdúcela. Repite diez veces. **Medir profundidad (2 s)** registra cuánto varía la estimación con la mano quieta. La entrega indicada corresponde al envío al controlador desde Windows.

### Probar movimientos rápidos con la cámara compartida

En el APK, inicia la sesión con **Compartir cámara con los mandos**, abre el visor y entra en **Mandos por cámara → Diagnóstico de manos**. Haz varios barridos laterales, frena e invierte el sentido, primero con la izquierda y luego con la derecha. Guarda el informe de cada pasada antes de cambiar de opción.

1. Mide con la cámara compartida a 15 FPS y OpenCV apagado.
2. En **Frecuencia de cámara compartida**, selecciona **30 FPS** o **Hasta 60 FPS** y repite los movimientos con la misma luz. Esta opción permite enviar más imágenes de la misma sesión si el sensor, la red y el procesamiento lo permiten.
3. Mantén la misma frecuencia y activa **Probar OpenCV con la cámara compartida** para comparar la ayuda adicional al buscar la palma. MediaPipe confirma los dedos y gestos. El flujo óptico se ejecuta localmente sobre un historial corto de imágenes en memoria.

La opción de 60 FPS solicita un rango Camera2 compatible con la resolución calibrada. Compara los FPS del sensor, los recibidos y los procesados durante la partida. **Usar los brazos para buscar las manos** emplea el codo y la muñeca visibles para orientar la búsqueda. Puedes desactivarlo en ese mismo panel para comparar el rendimiento.

El informe de texto incluye los resultados confirmados de cada mano, los FPS recibidos y procesados y el intervalo máximo sin recibir imágenes. El tiempo p95 mide desde que el visor recibe o selecciona la imagen hasta que tiene el resultado de las manos. El recorrido posterior hasta SteamVR se puede comprobar mediante el indicador de entrega.

### Grabar un patrón

En **Seguimiento 6DoF → Grabar calibración de cámara**, deja la cámara trasera y los FPS que quieras mantener en el perfil. Con el patrón fijo y bien iluminado, pulsa **Iniciar grabación**. Cuando aparezca la vista previa, inclina y gira el teléfono sobre los tres ejes, muévelo a los lados y cambia la distancia. Mantén el patrón nítido en la imagen y anota cuánto mide de borde a borde un cuadrado negro. La captura dura como máximo 75 segundos. Pulsa **Guardar ZIP** y elige una carpeta local. La captura funciona sin PC conectada y se guarda en el teléfono hasta que el usuario exporte una copia.

El grabador usa la misma sesión `TEMPLATE_PREVIEW`, formato `YUV_420_888`, reloj `REALTIME` y configuración de estabilización del seguimiento. Prefiere 1280×720 y registra la resolución elegida. Guarda JPEG de la imagen en grises, los resultados de Camera2 emparejados por marca de tiempo y ambos flujos IMU sin interpolar. Si el dispositivo admite enfoque fijo, `requestedFocusDistance` contiene el valor que debe copiarse a `cam0.auravr_focus_distance` en el perfil final de AuraVR. Usa también el ID, la resolución y los FPS de la sesión al configurar el seguimiento. Los perfiles previos pueden omitir el ajuste de enfoque.

Para revisar el ZIP en el PC y preparar las entradas para Kalibr, ejecuta:

```powershell
python android/tools/calibration_capture.py AuraVR-calibracion.zip --kalibr build/calibracion-cam-imu
```

El validador muestra la cobertura de ambos sensores y los cambios que haya reportado Camera2. La exportación conserva las marcas de tiempo del hardware. Todavía se debe ajustar y validar el perfil con la medida real del patrón. Para caracterizar la deriva de la IMU en reposo se necesita una medición aparte, con el teléfono quieto. Guarda localmente las capturas, que pueden mostrar el entorno del usuario.

## Compilar

Instala JDK 17, Git, Android SDK Platform 34 y Build Tools 34.0.0, NDK 26.1.10909125, CMake 3.22.1 y Platform-Tools. Define `JAVA_HOME` y `ANDROID_HOME` si las herramientas no están configuradas. Desde la raíz de AuraVR ejecuta:

```powershell
.\android\Build.ps1
```

El script prepara [OpenVINS Mobile en la revisión fijada](https://github.com/goldbattle/open_vins_mobile/tree/f0c465695c67c0eac786f4edf83a68109a6a58a9) y su [submódulo OpenVINS](https://github.com/rpng/open_vins/tree/6b4abfd2c9be2cdfbaf329efcb8d8cb219c6955f). El resultado para ARM64 está en `android/app/build/outputs/apk/debug/app-debug.apk`. La aplicación y este código de integración Android se distribuyen bajo la [GPLv3](LICENSE). Para reconstruir el APK se necesitan estos archivos y las dos revisiones fijadas.
