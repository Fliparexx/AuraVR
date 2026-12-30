<div align="center">

🌐 **English** · [Español](docs/readme/es.md) · [Français](docs/readme/fr.md) · [Italiano](docs/readme/it.md) · [Deutsch](docs/readme/de.md) · [Português (Brasil)](docs/readme/pt-BR.md)<br>
[Polski](docs/readme/pl.md) · [Русский](docs/readme/ru.md) · [日本語](docs/readme/ja.md) · [한국어](docs/readme/ko.md) · [简体中文](docs/readme/zh-Hans.md) · [繁體中文](docs/readme/zh-Hant.md)

<h1><img src="docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Your PC runs the game. Your phone becomes the headset.**

**Download · v0.4.9** &nbsp; [Release notes](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [All releases](https://github.com/Fliparexx/AuraVR/releases)

[![Windows server x64 (ZIP)](docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android app ARM64 (APK)](docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Screenshots](#screenshots) · [Quick start](#start) · [Hand gestures](#gestures) · [Webcam and 6DoF](#tracking) · [Build](#build) · [License](#license)

</div>

Scan the AuraVR QR code, slide your phone into a Cardboard headset and launch a SteamVR game. Windows streams stereo video and audio over Wi-Fi. You can also stream a monitor or a single window to play on a big virtual screen.

| 🎮 Video | 🖐️ Hands | 🧭 Head tracking |
| --- | --- | --- |
| Choose H.264, HEVC or AV1. Adjust resolution up to 4K, bitrate and sharpness. | The rear camera tracks each hand as a separate controller. Pinch your thumb and index finger to fire or make a fist to grab. | The phone’s gyroscope tracks rotation. For position, use the PC webcam or OpenVINS with a valid camera–IMU calibration. **[ARCore](https://developers.google.com/ar/devices)** · Use your phone camera without a webcam or calibration files. |

## Interface languages

The server, Android app and web viewer support all 12 languages listed above. On first launch they use your system language if available, otherwise English.

- **Windows** — Choose a language below the AuraVR 2K title. Reopen the webcam panel if it was already open.
- **Android** — Tap 🌐 on the home screen. The built-in viewer follows the app language.
- **Browser** — Choose a language on the start screen. Your browser remembers it.

Translations work offline. Some were generated automatically. Please [report unclear wording](https://github.com/Fliparexx/AuraVR/issues) with the language and screen name.

<a name="screenshots"></a>

## Screenshots

On Windows, choose the resolution, frame rate and sharpness before starting the server. The screenshot shows the idle video panel with the network address hidden.

[![Windows server with resolution, bitrate, sharpness and audio settings](docs/imagenes/en/servidor-windows.png)](docs/imagenes/en/servidor-windows.png)

On Android, tap **Scan PC QR code** to pair over Wi-Fi. You can also open the viewer or test 6DoF tracking here. This screenshot shows AuraVR 0.4.9 on an Android emulator.

<p align="center">
  <a href="docs/imagenes/en/conexion-android.png"><img src="docs/imagenes/en/conexion-android.png" width="320" alt="Android home screen with Wi-Fi pairing, viewer and 6DoF controls"></a>
</p>

<a name="start"></a>

## Quick start

1. Download and extract the Windows ZIP. Run `AuraVR.Server.exe` from the extracted folder. Local builds put it in `dist\AuraVR`.
2. With SteamVR closed, select a resolution under **Video and capture**. For UHD choose **3840 × 2160 (4K UHD)**. Try 30 FPS the first time you use 4K.
3. In **SteamVR and logs**, click **Enable AuraVR driver**, then **Start server and launch SteamVR**. If SteamVR asks for room setup, choose standing only. You can play seated.
4. For the app, choose **QR code for Android** on Windows. On the phone tap **Scan PC QR code**, then **Enter VR**. Place the phone horizontally in the headset. For the web viewer choose **QR code for browser** on Windows instead.
5. Launch the game from Steam. Tap the phone screen to check the resolution, active codec and FPS. To return to your previous headset, select **Restore previous driver**.

## Connect your phone

Anyone on the local network may be able to access the stream while the server runs. Use a trusted network.

- **App QR code** — The app checks the PC certificate fingerprint. Scan the new code after each server restart. If the fingerprint differs, check that the selected address belongs to the phone’s network before pairing again. Keep the QR code and link private.
- **Wi-Fi or USB tethering** — Select the matching network interface in AuraVR and open the QR code’s HTTPS link. The browser needs a secure context for the gyroscope and WebCodecs. The server uses a local certificate. If the browser still flags the page as insecure, try the Android ADB tunnel.
- **Android USB with ADB** — Install [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), connect the phone, enable and authorize USB debugging, then click **USB cable (ADB)**. Open `http://localhost:8080` on the phone. The tunnel connects through the phone’s own `localhost` and avoids the LAN HTTPS certificate.

### Test QR pairing on Windows

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` checks the certificate, API access and WebSocket messages using AuraVR’s HTTPS server and a private Windows channel. It also verifies that an incorrect fingerprint and an invalid session key are rejected.

To test the PC’s TCP connection too, close the server, build the native component and run this command from the project root.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

If only the network test fails, try the current QR code on the phone. An intermediary that re-signs HTTPS certificates changes the fingerprint, so AuraVR must reject the connection. Always verify pairing on the phone itself.

## Game settings

- **Direct SteamVR** — The driver sends a stereo frame from the compositor. **3840 × 2160** covers both eyes, **1920 × 2160** per eye. Restart SteamVR from AuraVR after changing headset resolution, refresh rate, field of view or render scale.
- **Non-VR games** — Select a monitor or window. Duplicate the picture for both eyes, simulate depth with a horizontal offset or keep a side-by-side (SBS) source. Output resolution scales the captured image. Window capture works best in windowed or borderless mode.
- **Video codecs** — Build 0.4.8 adds HEVC (H.265) and AV1 to H.264 and JPEG. Update both the server and APK or open the updated server’s web viewer over HTTPS.
- **Compatibility** — Start with H.264. Try HEVC if both devices support it. Compare FPS and encoding time before using AV1 in a game. The PC needs a Windows Media Foundation encoder and the viewer needs a compatible WebCodecs decoder. All viewers share one stream. If encoding fails or a viewer lacks support, AuraVR tries H.264, then JPEG. Check the active codec on the server panel or in viewer stats.
- **Quality** — Set a target of 10–250 Mbps for H.264, HEVC or AV1. Try **Headset settings → Smooth gradients** on skies and dark scenes. The filter also works with JPEG, which has its own **JPEG quality (%)** slider.
- **Shinecon SC-G06** — On the PC select **Lenses and tracking → Headset profile → Shinecon SC-G06**. The profile uses the manufacturer’s optical QR code. Enter the physical screen diagonal under **Headset settings** on the phone. The default of 6.67 inches matches the POCO X6 Pro. [Shinecon profile](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Optics** — Adjust the lens profile, IPD, scale and chromatic aberration on the PC. On the phone, switch tracking methods, disable lens correction or rotate the image.
- **Sharpness** — Set **Headset sharpness** under **Video and capture** on Windows. On the phone, tap the picture, then **Sharpness** to override it or select **Use PC setting**. The panel shows the rendered pixel dimensions. The **2712 × 1220 (POCO X6 Pro)** preset matches that phone’s display.
- **Controls** — Double-tap or press `Ctrl + Alt + R` to recenter. Toggle gyroscope mouse control in non-VR games with `Ctrl + Alt + M`. In SteamVR, connect AuraVR 2K for position tracking with the Android camera and IMU.
- **Audio** — Enable PC audio to stream the default Windows output. Tap **Enter VR** to start playback.

<a name="gestures"></a>

## Camera controllers in SteamVR

1. On the PC, check **Allow camera controllers** in **SteamVR and logs** and launch SteamVR from AuraVR.
2. In the connected viewer, tap the screen and choose **Hands**. Enable the rear camera and grant access. Use a trusted HTTPS link or the USB ADB tunnel.
3. Keep the camera clear and your hands well lit and in view. If the sides are reversed, select **Swap left and right hands** on the phone.
4. Open **Camera controllers** on the phone to see which hands are visible and which buttons they activate as you curl or release your fingers.
5. **Automatic rear camera (wide angle if available)** starts with the standard rear camera, then uses the ultrawide if the browser identifies it or allows optical zoom below 1×. The viewer shows the active lens. You can also choose **Standard rear camera only** or a numbered lens. On the POCO X6 Pro the default wide-angle diagonal field of view is 120°. [Phone specifications](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Gesture | SteamVR input |
| --- | --- |
| Pinch thumb and index finger | Trigger |
| Make a fist, or curl three fingers with classic grip enabled | Grip |
| Pinch thumb and middle finger | X / A |
| Pinch thumb and ring finger | Y / B |
| Pinch thumb and little finger, then move your hand | Joystick |
| Curl your index finger while keeping your thumb and little finger together | Joystick click |
| Hold a V with the left index and middle fingers for half a second | Game menu |
| Hold a V with the right index and middle fingers for half a second | System (SteamVR dashboard) |
| Rest your thumb at the base of your index finger | Thumb rest touch |

Each controller works independently. Losing one hand releases only its buttons. With AuraVR 2K, controllers can use Android camera frames and the matching 6DoF pose at capture time. Hand depth remains approximate. If a game has no automatic bindings, map the AuraVR controller actions in SteamVR settings.

<a name="tracking"></a>

## 6DoF head tracking

### PC webcam and phone gyroscope (experimental)

1. On Windows choose **SteamVR direct → SteamVR and logs → Body tracking with PC webcam**. The panel uses Microsoft Edge WebView2 and a local MediaPipe Pose model. You can test it before starting the server.
2. Click **Enable camera** and grant access. Keep the laptop level and stationary. Frame your shoulders and hips so both stay visible when you crouch. Only one person should be in view.
3. Enter the initial horizontal distance from camera to torso and the shoulder-to-hip length on the same side in centimeters. The defaults are examples. Stop ARCore / OpenVINS tracking on Android if running. Click **Center in 5 seconds and use in SteamVR**, face the laptop and stand still until XYZ values appear.
4. Move a known distance along each axis. X increases to your right, Y decreases when you crouch and Z decreases as you approach the camera. Slowly turn in place, including facing away. If readings drift or tracking drops, check framing, lighting and measurements.
5. Leave the panel open, connect the viewer and face the laptop. Double-tap or press `Ctrl + Alt + R` to recenter. To switch back to ARCore / OpenVINS, click **Stop** and restart tracking on Android. Webcam settings are independent of your calibration files.

The phone measures rotation. The webcam estimates motion from the midpoint between your shoulders and the apparent size of your torso. Turning sideways, leaning or hiding your hips can affect depth or interrupt tracking. If the torso disappears, AuraVR holds the last position and keeps the gyroscope active. The panel reports the loss and eases back into tracking. Images stay on the PC.

#### Arms and legs in SteamVR

Keep **Arms and legs in SteamVR** enabled. Step back until your feet and raised hands fit in the frame. The preview shows your left side in green and right side in purple. Test each limb separately before putting on the headset.

The PC remembers your camera, both measurements and limb setting. Recheck the distance if you move and recenter at the start of each session.

With the headset connected, AuraVR publishes seven body trackers.

- **Waist** — `AURAVR-waist`
- **Elbows** — `left_elbow` / `right_elbow`
- **Knees** — `left_knee` / `right_knee`
- **Feet** — `left_foot` / `right_foot`

With **Hands** enabled, the phone fully controls the depth, rotation and gestures of each hand it detects. **Left** and **Right** show each controller’s source. When a hand disappears, its buttons release. After several missed frames the webcam can move that controller until the phone sees the hand again. The other hand works independently.

Enable **Hands from phone only** to prevent this handoff while keeping webcam body tracking. If the phone loses a hand, its controller stops tracking after a short delay. This setting is saved on the PC.

Restart SteamVR after updating the Windows driver. For games with full-body tracking (FBT), enable it, calibrate your avatar as directed and assign the tracker IDs above if asked. Each game decides which body parts to animate. A single camera can only estimate limb depth and orientation.

### ARCore & OpenVINS on Android

**[ARCore](https://developers.google.com/ar/devices)** · Use your phone camera without a webcam or calibration files. 6DoF tracking → ARCore → Test tracking on this phone

**OpenVINS** · AuraVR 2K uses OpenVINS to combine a rear camera, accelerometer and gyroscope. Scan the connection QR code in the app to play over Wi-Fi. 6DoF requires a valid camera–IMU calibration for the phone and capture settings. Measure and save the camera-to-eye offset separately with the phone in the headset. [Setup, calibration and testing](docs/seguimiento-6dof.md)

Use **Position tracking (6DoF)** under **SteamVR and logs** on Windows to control ARCore / OpenVINS during a session. On Android, **Open viewer** shows the game in the app with or without 6DoF. You can also use Chrome.

Dual-camera stereo capture is a subject of research for a future version. [POCO X6 Pro Camera2 report](docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Build

Use Windows x64 with the .NET 10 SDK and Zig. The script uses Zig from `.buildtools` if available.

```powershell
.\build.ps1
```

The build writes to `dist\AuraVR`. To run it, install both **.NET 10 Desktop** and **ASP.NET Core 10** on Windows x64.

<a name="license"></a>

## License

AuraVR’s own code is licensed under [GNU GPLv3](LICENSE) (`GPL-3.0-only`). You can use, study, modify and share it. When distributing a build, retain the notices and make the corresponding source code available under the terms of the GPLv3.

[Third-party notices and WebView2 permission](THIRD-PARTY-NOTICES.md) · [Android build instructions](android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](LICENSE)

---

<div align="center">

🌐 **English** · [Español](docs/readme/es.md) · [Français](docs/readme/fr.md) · [Italiano](docs/readme/it.md) · [Deutsch](docs/readme/de.md) · [Português (Brasil)](docs/readme/pt-BR.md)<br>
[Polski](docs/readme/pl.md) · [Русский](docs/readme/ru.md) · [日本語](docs/readme/ja.md) · [한국어](docs/readme/ko.md) · [简体中文](docs/readme/zh-Hans.md) · [繁體中文](docs/readme/zh-Hant.md)

</div>
