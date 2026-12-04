# AuraVR VIO para Android

El botón **Abrir visor** muestra el juego de AuraVR dentro de la app, en horizontal. También puedes abrirlo en Chrome. El seguimiento 6DoF es opcional y se puede activar desde Windows. Cuando lo inicias en Android, Camera2 alimenta OpenVINS con imágenes de la cámara trasera y muestras de la IMU. Un servicio en primer plano mantiene el seguimiento al pasar al visor y puede compartir imágenes con los mandos.

## Compilar

Instala JDK 17, Git, Android SDK Platform 34 y Build Tools 34.0.0, NDK 26.1.10909125, CMake 3.22.1 y Platform-Tools. Define `JAVA_HOME` y `ANDROID_HOME` si las herramientas no están configuradas. Desde la raíz de AuraVR ejecuta:

```powershell
.\android\Build.ps1
```

El script prepara [OpenVINS Mobile en la revisión fijada](https://github.com/goldbattle/open_vins_mobile/tree/f0c465695c67c0eac786f4edf83a68109a6a58a9) y su [submódulo OpenVINS](https://github.com/rpng/open_vins/tree/6b4abfd2c9be2cdfbaf329efcb8d8cb219c6955f). El resultado para ARM64 está en `android/app/build/outputs/apk/debug/app-debug.apk`. La aplicación y este código de integración Android se distribuyen bajo la [GPLv3](LICENSE). Para reconstruir el APK se necesitan estos archivos y las dos revisiones fijadas.

## Preparar el teléfono

1. Abre el APK desde Archivos para instalarlo. Pon la PC y el teléfono en la misma red, inicia AuraVR Windows, escanea el QR de AuraVR y toca **Vincular AuraVR VIO por Wi‑Fi** en Chrome. Si Chrome no abre la app, toca **Copiar enlace de vinculación** y pégalo en AuraVR VIO. Ya puedes usar **Abrir visor** aunque el seguimiento posicional esté desactivado.
2. Abre AuraVR VIO. Consulta **Diagnóstico de cámaras** y elige el ID de la lente que usaste para la calibración. La lente debe ofrecer la resolución YUV del perfil y reloj `REALTIME` para compartir la base de tiempo con la IMU. Un primer ensayo razonable es **640 × 480 a 30 FPS** si el perfil medido y Camera2 admiten ese modo.
3. Importa el archivo cámara–IMU y el archivo IMU. El primero debe contener `cam0`, modelo pinhole, cuatro intrínsecos, cuatro coeficientes `radtan` o `equidistant`, resolución, `timeshift_cam_imu` y transformación rígida `T_cam_imu` o `T_imu_cam`. El segundo usa el esquema OpenVINS con `imu0`, las cuatro densidades de ruido y caminata aleatoria, y las matrices `Tw`, `Ta`, `R_IMUtoACC`, `R_IMUtoGYRO` y `Tg`. Usa el ejemplo como esquema y rellena los valores de tu propia calibración. [Calibración de OpenVINS](https://docs.openvins.com/gs-calibration.html) · [Esquema IMU upstream](https://github.com/goldbattle/open_vins_mobile/blob/f0c465695c67c0eac786f4edf83a68109a6a58a9/app_device/config/kalibr_imu_chain.yaml)
4. Introduce el desplazamiento cámara–ojos de tu montaje en centímetros, con +X hacia la derecha, +Y arriba y +Z hacia tus ojos. Añade el giro del montaje si hace falta. Para jugar con las manos, activa **Compartir fotogramas calibrados con los mandos** y habilita los mandos en Windows.
5. En Windows elige SteamVR y activa **Seguimiento posicional (6DoF)**. En Android pulsa **Iniciar seguimiento** y déjalo inicializar frente a una escena con textura. Abre el visor integrado y pulsa **Recentrar** una vez adquirida la posición.

Puedes usar **Cable USB (ADB)** de forma opcional. Activa el túnel en Windows y selecciona USB en AuraVR VIO. Si lo haces desde terminal, el puerto predeterminado se reenvía con `adb reverse tcp:8080 tcp:8080`.

Por Wi-Fi, repite el emparejamiento con el QR actual después de reiniciar el servidor. AuraVR VIO comprueba la huella del certificado de Windows incluida en el enlace. El certificado local que muestra Chrome pertenece a la conexión habitual del visor web.

La calibración cámara–IMU es un paso previo y distinto de medir el montaje. El seguimiento durante el juego usa rasgos naturales. La adquisición inicial, la deriva y la temperatura deben medirse en el POCO con la calibración real. Consulta la [prueba física de cabeza, manos y vídeo](../docs/seguimiento-6dof.md).
