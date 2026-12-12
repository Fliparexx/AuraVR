# Dependencias de AuraVR

- El panel de seguimiento corporal de Windows utiliza Microsoft Edge WebView2 SDK 1.0.3537.50 y el modelo MediaPipe Pose Landmarker Lite. [Licencia de WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3537.50/License)

- AuraVR incluye la cabecera del SDK OpenVR de Valve Corporation, distribuida bajo la licencia BSD de tres cláusulas. [Licencia de OpenVR](third_party/OpenVR-LICENSE.txt)
- AuraVR usa QRCoder 1.6.0 de Raffael Herrmann bajo la licencia MIT. [Licencia de QRCoder](third_party/QRCoder-LICENSE.txt)
- AuraVR usa MediaPipe Tasks Vision 0.10.32 y los modelos Hand Landmarker y Pose Landmarker Lite de Google para el seguimiento local de manos. [Licencia Apache 2.0](third_party/MediaPipe-LICENSE.txt) · [Documentación del modelo](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker)
- El componente Android incorpora OpenVINS Mobile y OpenVINS bajo GPLv3 con sus dependencias nativas. El APK se construye por separado y se comunica con Windows por WebSocket. [OpenVINS Mobile](https://github.com/goldbattle/open_vins_mobile) · [OpenVINS](https://github.com/rpng/open_vins)
- El lector QR de Android usa ZXing y ZXing Android Embedded de Journey Mobile, bajo Apache 2.0. El visor integrado usa AndroidX WebKit bajo la misma licencia. [ZXing](https://github.com/zxing/zxing) · [ZXing Android Embedded](https://github.com/journeyapps/zxing-android-embedded) · [AndroidX](https://source.android.com/docs/setup/about/licenses)
