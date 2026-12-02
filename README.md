# AuraVR 2K

Usa un teléfono con giroscopio como visor Cardboard para SteamVR en Windows. AuraVR también transmite el monitor o una ventana para jugar títulos de PC convencionales.

## Empezar

1. Descarga y descomprime el ZIP de Windows. Abre `AuraVR.Server.exe` desde la carpeta extraída. La compilación local coloca el ejecutable en `dist\AuraVR`. [Descargas de AuraVR](https://github.com/Fliparexx/AuraVR/releases)
2. Con SteamVR cerrado, elige la resolución en **Vídeo 2K+ y Captura**. Para UHD selecciona **3840 × 2160 (4K UHD)**. Empieza a 30 FPS si estás probando 4K por primera vez.
3. En **SteamVR y Registro**, pulsa **Activar controlador AuraVR** y luego **Iniciar servidor y abrir SteamVR**. Si SteamVR pide configurar la habitación, elige la configuración de pie y úsala sentado.
4. Escanea el QR con tu teléfono. Pulsa **Entrar en modo VR**, permite el acceso al sensor si el navegador lo solicita y coloca el teléfono horizontalmente en el visor.
5. Abre el juego desde Steam. Verifica la resolución, el códec y los FPS recibidos tocando la pantalla del teléfono. El botón **Restaurar Driver Anterior** permite volver al visor que tenías configurado.

## Conexión del teléfono

La transmisión está disponible en la red local mientras el servidor está activo. Úsala en una red de confianza.

- **Wi-Fi o anclaje USB.** Elige la interfaz correspondiente en AuraVR y abre el enlace HTTPS del QR. El giroscopio y WebCodecs requieren que el navegador considere segura la página. El enlace sirve un certificado local. Si el navegador sigue marcando la página como insegura, en Android puedes usar el túnel ADB.
- **USB ADB en Android.** Con [Platform-Tools](https://developer.android.com/tools/releases/platform-tools) instalado, conecta el teléfono, habilita y autoriza la depuración USB y pulsa **Cable USB (ADB)** en AuraVR. Abre en el teléfono la dirección `http://localhost:8080` que muestra la aplicación. Con este túnel el navegador se conecta a su propio `localhost`, sin pasar por el certificado HTTPS de la red.

## Ajustes de juego

- **SteamVR directo.** El controlador entrega un cuadro estereoscópico del compositor. Los **3840 × 2160** abarcan ambos ojos, con **1920 × 2160** por ojo en el cuadro transmitido. Reinicia SteamVR desde AuraVR después de cambiar la resolución, los Hz, el FOV o la escala de render del visor.
- **Juegos convencionales.** Elige monitor o ventana. Puedes duplicar la imagen para ambos ojos, simular profundidad con un desplazamiento horizontal o conservar una fuente SBS. La resolución de salida escala la imagen capturada. El modo ventana funciona mejor con juegos en modo ventana o sin bordes.
- **Calidad.** Ajusta resolución, bitrate y el objetivo de hasta 165 FPS. AuraVR intenta H.264 por hardware y usa codificación por software o JPEG si hace falta. Los FPS sostenidos dependen del equipo, el teléfono y la conexión.
- **Visor.** Ajusta el perfil de lente, IPD, escala y aberración cromática desde la PC. En el móvil puedes cambiar el método de seguimiento, desactivar la corrección de lente y girar la imagen.
- **Nitidez.** Ajusta **Nitidez del visor** en **Vídeo 2K+ y Captura** desde Windows. En el teléfono, toca la imagen y pulsa **Nitidez** para usar un ajuste local o volver a **Usar ajuste de la PC**. El panel muestra los píxeles que dibuja el visor. El perfil **2712 × 1220 (POCO X6 Pro)** ajusta la resolución de video a la pantalla de ese teléfono.
- **Controles.** Recentrado con doble toque o `Ctrl + Alt + R`. Activa o pausa el ratón por giroscopio para juegos convencionales con `Ctrl + Alt + M`. El seguimiento del teléfono es rotacional (3DoF). Los juegos que exigen mandos VR con seguimiento requieren sus propios dispositivos compatibles.
- **Audio.** La opción de audio del PC transmite al teléfono la salida predeterminada de Windows. Pulsa **Entrar en modo VR** para habilitar la reproducción.

## Compilar

Usa Windows x64 con .NET 10 SDK y Zig. El script usa la copia de Zig incluida en `.buildtools` si está disponible.

```powershell
.\build.ps1
```

La compilación genera `dist\AuraVR`. Para ejecutar esa distribución necesitas los runtimes **.NET 10 Desktop** y **ASP.NET Core 10** en Windows x64.

Consulta los [avisos de dependencias](THIRD-PARTY-NOTICES.md).
