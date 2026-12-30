# Dependencias de AuraVR

El código propio de AuraVR se distribuye bajo la [GNU GPL, versión 3](LICENSE) (`GPL-3.0-only`). Las bibliotecas, cabeceras, modelos y componentes de terceros conservan sus respectivas licencias.

## Permiso adicional para el servidor Windows

Conforme a la sección 7 de la GPLv3, los titulares del código propio del servidor Windows de AuraVR permiten enlazar ese código con Microsoft Edge WebView2 y distribuir el resultado conforme a las condiciones de la GPLv3 para AuraVR y las condiciones de Microsoft para WebView2. Este permiso se limita al servidor Windows y a los derechos sobre el código propio de AuraVR.

## Componentes

- El APK incorpora el SDK de ARCore de Google 1.48.0 como opción de seguimiento. Google Play Services para RA se instala por separado en dispositivos compatibles. [Condiciones de ARCore](https://developers.google.com/ar/develop/terms) · [Tratamiento de datos](https://support.google.com/ar?p=how-google-play-services-for-ar-handles-your-data)

- El panel de seguimiento corporal de Windows utiliza Microsoft Edge WebView2 SDK 1.0.3537.50 y el modelo MediaPipe Pose Landmarker Lite. [Licencia de WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3537.50/License)

- AuraVR incluye la cabecera del SDK OpenVR de Valve Corporation, distribuida bajo la licencia BSD de tres cláusulas. [Licencia de OpenVR](third_party/OpenVR-LICENSE.txt)
- AuraVR usa QRCoder 1.6.0 de Raffael Herrmann bajo la licencia MIT. [Licencia de QRCoder](third_party/QRCoder-LICENSE.txt)
- AuraVR usa MediaPipe Tasks Vision 0.10.32 y los modelos Hand Landmarker y Pose Landmarker Lite de Google para el seguimiento local de manos. [Licencia Apache 2.0](third_party/MediaPipe-LICENSE.txt) · [Documentación del modelo](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)
- El componente Android incorpora OpenVINS Mobile y OpenVINS bajo GPLv3 con sus dependencias nativas. El APK se construye por separado y se comunica con Windows por WebSocket. [OpenVINS Mobile](https://github.com/goldbattle/open_vins_mobile) · [OpenVINS](https://github.com/rpng/open_vins)
- El transporte de Android usa [OkHttp](https://github.com/square/okhttp) y [Okio](https://github.com/square/okio) bajo Apache 2.0. Las revisiones y el proceso de compilación de OpenVINS se detallan en la [guía de Android](android/README.md).
- El servidor llama a los codificadores disponibles en Windows mediante Media Foundation. El visor usa WebCodecs del navegador o de Android System WebView. AuraVR no incluye binarios de FFmpeg ni concede licencias de patentes de terceros sobre los formatos de video.
- El lector QR de Android usa ZXing y ZXing Android Embedded de Journey Mobile, bajo Apache 2.0. El visor integrado usa AndroidX WebKit bajo la misma licencia. [ZXing](https://github.com/zxing/zxing) · [ZXing Android Embedded](https://github.com/journeyapps/zxing-android-embedded) · [AndroidX](https://source.android.com/docs/setup/about/licenses)
