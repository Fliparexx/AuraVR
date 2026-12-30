<div align="center">

🌐 [English](../../README.md) · **Español** · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Tu PC renderiza el juego. Tu teléfono te lleva dentro.**

**Descargar · v0.4.9** &nbsp; [Novedades](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Todas las versiones](https://github.com/Fliparexx/AuraVR/releases)

[![Servidor de Windows x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Aplicación de Android ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Capturas](#screenshots) · [Primeros pasos](#start) · [Gestos](#gestures) · [Webcam y 6DoF](#tracking) · [Compilar](#build) · [Licencia](#license)

</div>

Coloca tu teléfono en un visor Cardboard, escanea el QR de AuraVR y abre tu juego en SteamVR. La imagen estereoscópica y el audio viajan por Wi-Fi desde Windows. También puedes transmitir un monitor o una ventana para jugar en pantalla grande dentro del visor.

| 🎮 La imagen | 🖐️ Tus manos | 🧭 El visor |
| --- | --- | --- |
| Elige H.264, HEVC o AV1 y ajusta la resolución hasta 4K, la tasa de bits y la nitidez. | La cámara trasera convierte cada mano en un mando independiente. Junta pulgar e índice para disparar y cierra el puño para agarrar. | Gira con el giroscopio del móvil. Para desplazarte, prueba la webcam del PC o usa OpenVINS con una calibración cámara–IMU válida. **[ARCore](https://developers.google.com/ar/devices)** · Usa la cámara del teléfono sin webcam ni archivos de calibración. |

## Idiomas

El servidor, la aplicación y el visor web incluyen español neutro, inglés, francés, italiano, alemán, portugués de Brasil, polaco, ruso, japonés, coreano, chino simplificado y chino tradicional. La primera vez se usa el idioma del sistema si está disponible. Si no hay una traducción compatible, se usa inglés.

- **Windows** — elige el idioma debajo de AuraVR 2K. Si tenías abierto el panel de la cámara de la PC, vuelve a abrirlo para aplicar el cambio.
- **Android** — pulsa 🌐 en la pantalla principal. El visor integrado usa ese mismo idioma.
- **Navegador** — usa el selector de la pantalla de inicio. La preferencia se guarda en el navegador.

Las traducciones se incluyen en la instalación y funcionan sin internet. Parte de la traducción es automática. Si encuentras un texto confuso, indica el idioma y la pantalla al [reportarlo](https://github.com/Fliparexx/AuraVR/issues).

<a name="screenshots"></a>

## Capturas de AuraVR

**En Windows** eliges la resolución, los FPS y la nitidez antes de iniciar el servidor. La captura muestra el panel de vídeo en reposo, con la dirección de red oculta.

[![Servidor de Windows con los ajustes de resolución, bitrate, nitidez y audio](../../docs/imagenes/es/servidor-windows.png)](../../docs/imagenes/es/servidor-windows.png)

**En Android** pulsas **Escanear QR de la PC** para vincular el teléfono por Wi-Fi. Desde esta pantalla también puedes abrir el visor o probar el seguimiento 6DoF. Captura de la interfaz de AuraVR 0.4.9 en un emulador Android.

<p align="center">
  <a href="../../docs/imagenes/es/conexion-android.png"><img src="../../docs/imagenes/es/conexion-android.png" width="320" alt="Pantalla inicial de Android con el botón Abrir visor, la conexión Wi-Fi y los controles de seguimiento 6DoF"></a>
</p>

<a name="start"></a>

## Empezar

1. Descarga y descomprime el ZIP de Windows. Abre `AuraVR.Server.exe` desde la carpeta extraída. La compilación local coloca el ejecutable en `dist\AuraVR`. [Descargas de AuraVR](https://github.com/Fliparexx/AuraVR/releases)
2. Con SteamVR cerrado, elige la resolución en **Video y captura**. Para UHD selecciona **3840 × 2160 (4K UHD)**. Empieza a 30 FPS si estás probando 4K por primera vez.
3. En **SteamVR y registro**, pulsa **Activar controlador AuraVR** y luego **Iniciar servidor y abrir SteamVR**. Si SteamVR pide configurar la habitación, elige la configuración de pie y úsala sentado.
4. Para usar la app Android, elige **QR para Android** en Windows. En el móvil pulsa **Escanear QR de la PC** y luego **Entrar en VR**. Coloca el teléfono en horizontal en el visor. Para entrar desde un navegador, elige **QR para el navegador** en Windows.
5. Abre el juego desde Steam. Verifica la resolución, el códec y los FPS recibidos tocando la pantalla del teléfono. El botón **Restaurar controlador anterior** permite volver al visor que tenías configurado.

## Conexión del teléfono

La transmisión está disponible en la red local mientras el servidor está activo. Úsala en una red de confianza.

- **QR de la aplicación.** La app comprueba la huella del certificado de la PC. Escanea el QR actual cada vez que reinicies el servidor. Si el certificado no coincide, verifica que la dirección seleccionada corresponda a la red del teléfono antes de volver a vincular. No compartas el QR ni su enlace.
- **Wi-Fi o anclaje USB.** Elige la interfaz correspondiente en AuraVR y abre el enlace HTTPS del QR. El giroscopio y WebCodecs requieren que el navegador considere segura la página. El enlace sirve un certificado local. Si el navegador sigue marcando la página como insegura, en Android puedes usar el túnel ADB.
- **USB ADB en Android.** Con [Platform-Tools](https://developer.android.com/tools/releases/platform-tools) instalado, conecta el teléfono, habilita y autoriza la depuración USB y pulsa **Cable USB (ADB)** en AuraVR. Abre en el teléfono la dirección `http://localhost:8080` que muestra la aplicación. Con este túnel el navegador se conecta a su propio `localhost`, sin pasar por el certificado HTTPS de la red.

### Comprobar la conexión por QR en Windows

La prueba `AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` usa el servidor HTTPS de AuraVR y un canal privado de Windows para comprobar el certificado, el acceso a la API y el intercambio por WebSocket. También exige que fallen una huella incorrecta y una clave de sesión inválida.

Para comprobar también la conexión TCP de la PC, cierra el servidor y compila el componente nativo. Ejecuta esta prueba desde la raíz del proyecto.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Si solo falla la prueba de red, comprueba en el teléfono el QR actual. Un intermediario que firme de nuevo el certificado HTTPS cambia su huella. AuraVR debe rechazar esa conexión. La prueba desde Windows no sustituye una conexión desde el teléfono.

## Ajustes de juego

- **SteamVR directo.** El controlador entrega un cuadro estereoscópico del compositor. Los **3840 × 2160** abarcan ambos ojos, con **1920 × 2160** por ojo en el cuadro transmitido. Reinicia SteamVR desde AuraVR después de cambiar la resolución, los Hz, el FOV o la escala de render del visor.
- **Juegos convencionales.** Elige monitor o ventana. Puedes duplicar la imagen para ambos ojos, simular profundidad con un desplazamiento horizontal o conservar una fuente SBS. La resolución de salida escala la imagen capturada. El modo ventana funciona mejor con juegos en modo ventana o sin bordes.
- **Códec de video.** A partir de la compilación 0.4.8, el servidor ofrece H.264, HEVC (H.265), AV1 y JPEG. Para usar HEVC y AV1, actualiza el servidor y el APK, o abre el visor web del servidor actualizado por HTTPS.
- **Compatibilidad.** Empieza con H.264. Si tu PC y tu teléfono lo admiten, prueba HEVC. Compara los FPS y el tiempo de codificación antes de usar AV1 para jugar. La PC necesita un codificador de Windows Media Foundation y el visor necesita un decodificador WebCodecs compatible. Todos los visores conectados comparten la misma transmisión. Si el códec elegido falla o algún visor no lo admite, AuraVR intenta H.264 y después JPEG. El panel del servidor y las estadísticas del visor muestran el códec activo.
- **Calidad.** H.264, HEVC y AV1 admiten una tasa objetivo de 10 a 250 Mbps. En **Ajustes del visor → Suavizar degradados** puedes comparar el efecto sobre cielos y zonas oscuras. El filtro también funciona en JPEG, cuya compresión se ajusta por separado con **Calidad JPEG**.
- **Shinecon SC-G06.** En la PC, selecciona **Lentes y seguimiento → Perfil del visor → Shinecon SC-G06**. El perfil usa el QR óptico del fabricante. En el móvil, **Ajustes del visor** permite indicar la diagonal física de la pantalla. El valor inicial de 6,67 pulgadas corresponde al POCO X6 Pro. [Perfil de Shinecon](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Visor.** Ajusta el perfil de lente, IPD, escala y aberración cromática desde la PC. En el móvil puedes cambiar el método de seguimiento, desactivar la corrección de lente y girar la imagen.
- **Nitidez.** Ajusta **Nitidez del visor** en **Video y captura** desde Windows. En el teléfono, toca la imagen y pulsa **Nitidez** para usar un ajuste local o volver a **Usar ajuste de la PC**. El panel muestra los píxeles que dibuja el visor. El perfil **2712 × 1220 (POCO X6 Pro)** ajusta la resolución de video a la pantalla de ese teléfono.
- **Controles.** Recentrado con doble toque o `Ctrl + Alt + R`. Activa o pausa el ratón por giroscopio para juegos convencionales con `Ctrl + Alt + M`. En modo SteamVR puedes conectar AuraVR 2K para añadir seguimiento posicional con la cámara y la IMU de Android.
- **Audio.** La opción de audio del PC transmite al teléfono la salida predeterminada de Windows. Pulsa **Entrar en VR** para habilitar la reproducción.

<a name="gestures"></a>

## Mandos por cámara en SteamVR

1. En **SteamVR y registro** de la PC, marca **Permitir mandos por cámara** y abre SteamVR desde AuraVR.
2. En el visor móvil conectado, toca la pantalla y pulsa **Manos**. Activa la cámara trasera y concede el permiso. Usa un enlace HTTPS de confianza o el túnel USB ADB.
3. Deja libre la cámara del visor y mantén las manos iluminadas en su campo de visión. Si aparecen al revés, usa **Intercambiar manos** en los ajustes del móvil.
4. Abre **Mandos por cámara** en el móvil para comprobar un gesto. Verás qué mano está visible y qué botón envía cada una al cerrar o soltar los dedos.
5. **Trasera automática** abre primero la cámara trasera normal y usa el ultra gran angular si el navegador permite identificarlo o aplicar zoom óptico inferior a 1×. El visor muestra qué lente consiguió abrir. Puedes elegir **Solo trasera normal** o seleccionar una lente numerada manualmente. El campo diagonal inicial del gran angular es de 120° para el POCO X6 Pro. [Especificaciones del teléfono](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Gesto | Control en SteamVR |
| --- | --- |
| Juntar el pulgar y el índice | Gatillo |
| Cerrar el puño (o tres dedos con el agarre clásico activado) | Agarre |
| Juntar el pulgar y el dedo medio | X / A |
| Juntar el pulgar y el anular | Y / B |
| Juntar el pulgar y el meñique y desplazar la mano | Joystick |
| Doblar el índice mientras mantienes la pinza de pulgar y meñique | Clic del joystick |
| Mantener una V con índice y medio de la mano izquierda durante medio segundo | Menú del juego |
| Mantener una V con índice y medio de la mano derecha durante medio segundo | Sistema (panel de SteamVR) |
| Apoyar el pulgar en la base del índice | Reposapulgar táctil |

Cada mando se activa de forma independiente. Si pierdes una mano de vista, solo se liberan los botones de esa mano. Con AuraVR 2K activo, los mandos pueden usar los fotogramas de la sesión de cámara de Android y la pose 6DoF correspondiente a su instante de captura. La profundidad de cada mano sigue siendo aproximada. Si un juego no asigna los botones automáticamente, abre los ajustes de mandos de SteamVR y asigna las acciones de los mandos AuraVR.

<a name="tracking"></a>

## Posición de cabeza 6DoF

### Webcam del PC y giroscopio del móvil (experimental)

1. En Windows elige **SteamVR directo → SteamVR y registro → Seguimiento corporal con cámara de la PC**. El panel usa Microsoft Edge WebView2 y el modelo local de MediaPipe Pose. Puedes probarlo antes de iniciar el servidor.
2. Pulsa **Activar cámara** y concede el permiso. Coloca el portátil fijo y nivelado, a una altura que permita ver los hombros y las caderas al agacharte. Una sola persona debe ocupar el encuadre.
3. Introduce la distancia horizontal inicial de la cámara al torso y la longitud del hombro a la cadera del mismo lado, en centímetros. Los valores iniciales son ejemplos. Si ARCore / OpenVINS está en ejecución, detén su seguimiento en Android. Pulsa **Centrar en 5 s y usar en SteamVR** y colócate mirando al portátil. Quédate quieto hasta que aparezcan los valores XYZ.
4. Comprueba una distancia conocida en cada dirección. Al ir a tu derecha aumenta X, al agacharte baja Y y al acercarte baja Z. Gira despacio en el sitio, incluida la vista de espaldas. Si las lecturas cambian mucho o se pierde la posición, comprueba el encuadre, la iluminación y las medidas.
5. Deja el panel abierto, conecta el visor al servidor y recentra mirando al portátil con doble toque o **Ctrl + Alt + R**. Para volver a ARCore / OpenVINS, pulsa **Detener** en el panel e inicia de nuevo el seguimiento en Android. Los archivos de calibración son independientes de la webcam.

El móvil mide la rotación. La webcam estima el desplazamiento a partir del centro de los hombros y el tamaño aparente del torso. Girar de perfil, inclinarse o tapar las caderas puede alterar la profundidad o interrumpir el seguimiento. Si se pierde el torso, se conserva el último desplazamiento y se sigue usando el giroscopio. El panel muestra la pérdida y recupera el movimiento gradualmente. La imagen se procesa en el PC.

#### Brazos y piernas en SteamVR

Deja marcada **Brazos y piernas en SteamVR** en el panel de la webcam. Aléjate lo suficiente para que entren los pies y las manos levantadas. La vista previa muestra el lado izquierdo en verde y el derecho en violeta. Comprueba cada extremidad por separado antes de ponerte el visor.

El panel recuerda en esta PC la cámara elegida, las dos medidas y la opción de brazos y piernas. Al iniciar una sesión, revisa la distancia si has cambiado de sitio y vuelve a centrar.

Con el visor conectado, AuraVR publica siete localizadores corporales. La cintura usa el identificador `AURAVR-waist`. Los pares de codos, rodillas y pies usan los sufijos `left_elbow` y `right_elbow`, `left_knee` y `right_knee`, `left_foot` y `right_foot`.

Con **Manos** activado, el móvil controla por completo cada mano que detecta, incluida la profundidad, el giro y los gestos. El panel indica el origen de cada mando en **Izq.** y **Der.**. Si pierde una mano se sueltan sus botones. Tras varias imágenes sin detectarla, la webcam puede mover ese mando hasta que el teléfono vuelva a verla. El otro mando funciona de forma independiente.

Marca **Manos solo del teléfono** para desactivar ese relevo y mantener el resto del cuerpo en la webcam. Si el móvil pierde una mano, el mando quedará sin seguimiento tras una pausa breve. La PC recuerda esta opción.

Reinicia SteamVR tras actualizar el controlador de Windows. Si el juego admite seguimiento de cuerpo completo (FBT), activa esa función y calibra el avatar siguiendo sus instrucciones. Si pide asignar localizadores, usa los identificadores anteriores. Cada juego decide qué partes anima. La profundidad y la orientación de las extremidades son estimaciones de una sola cámara.

### ARCore & OpenVINS en Android

**[ARCore](https://developers.google.com/ar/devices)** · Usa la cámara del teléfono sin webcam ni archivos de calibración. Seguimiento 6DoF → ARCore → Probar seguimiento en este teléfono

**OpenVINS** · El componente Android AuraVR 2K usa OpenVINS para combinar una cámara trasera, el acelerómetro y el giroscopio. Escanea el QR de conexión desde la app para usar el visor por Wi-Fi. El 6DoF requiere una calibración cámara–IMU válida para el teléfono y la configuración de captura. El ajuste cámara–ojos se mide en el visor y se conserva por separado. [Instalación, calibración y pruebas](../../docs/seguimiento-6dof.md)

**Seguimiento posicional (6DoF)**, en **SteamVR y registro** de Windows, controla el seguimiento de ARCore / OpenVINS durante la sesión. En Android, **Abrir visor** muestra el juego dentro de la app con o sin 6DoF. El visor de Chrome sigue disponible.

La viabilidad de una futura captura estéreo se estudia por separado. [Informe Camera2 del POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Compilar

Usa Windows x64 con .NET 10 SDK y Zig. El script usa la copia de Zig incluida en `.buildtools` si está disponible.

```powershell
.\build.ps1
```

La compilación genera `dist\AuraVR`. Para ejecutar esa distribución necesitas los runtimes **.NET 10 Desktop** y **ASP.NET Core 10** en Windows x64.

<a name="license"></a>

## Licencia

El código propio de AuraVR se distribuye bajo la [GNU GPL versión 3](../../LICENSE) (`GPL-3.0-only`). Puedes usarlo, estudiarlo, modificarlo y compartirlo. Si distribuyes una compilación, conserva los avisos y facilita el código fuente correspondiente en las condiciones de la GPLv3.

Consulta los [avisos de terceros y el permiso para WebView2](../../THIRD-PARTY-NOTICES.md) y las [instrucciones de compilación de Android](../../android/README.md).

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · **Español** · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
