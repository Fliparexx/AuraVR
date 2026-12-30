<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · **Deutsch** · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Der PC berechnet das Spiel. Dein Smartphone wird zur VR-Brille.**

**Herunterladen · v0.4.9** &nbsp; [Änderungen](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Alle Versionen](https://github.com/Fliparexx/AuraVR/releases)

[![Windows-Server x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android-App ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Screenshots](#screenshots) · [Schnellstart](#start) · [Handgesten](#gestures) · [Webcam und 6DoF](#tracking) · [Kompilieren](#build) · [Lizenz](#license)

</div>

Scanne den QR-Code von AuraVR, leg das Smartphone in eine Cardboard-Brille und starte ein SteamVR-Spiel. Windows überträgt Stereobild und Ton per WLAN. Du kannst auch einen Monitor oder ein Fenster auf einer großen virtuellen Leinwand anzeigen.

| 🎮 Video | 🖐️ Hände | 🧭 Kopfbewegung |
| --- | --- | --- |
| Wähle H.264, HEVC oder AV1 und stelle Auflösung bis 4K, Bitrate und Schärfe ein. | Die Rückkamera erfasst jede Hand als eigenen Controller. Zum Schießen führst du Daumen und Zeigefinger zusammen, zum Greifen machst du eine Faust. | Das Gyroskop misst die Drehung. Für die Position nutze die PC-Webcam oder OpenVINS mit gültiger Kamera-IMU-Kalibrierung. **[ARCore](https://developers.google.com/ar/devices)** · Nutze die Smartphone-Kamera ohne Webcam oder Kalibrierungsdateien. |

## Sprache der Oberfläche

Server, Android-App und Webviewer unterstützen die zwölf oben aufgeführten Sprachen. Beim ersten Start verwenden sie die Systemsprache, falls verfügbar, sonst Englisch.

- **Windows** — Wähle die Sprache unter dem Titel AuraVR 2K. Wenn das Webcam-Fenster bereits offen war, öffne es erneut.
- **Android** — Tippe auf dem Startbildschirm auf 🌐. Der integrierte Viewer übernimmt die Sprache der App.
- **Browser** — Wähle auf der Startseite eine Sprache. Der Browser speichert deine Wahl.

Die Übersetzungen funktionieren offline und sind teilweise maschinell erstellt. Gib bei [unklaren Texten](https://github.com/Fliparexx/AuraVR/issues) die Sprache und die betroffene Ansicht an.

<a name="screenshots"></a>

## Screenshots

Unter Windows stellst du vor dem Serverstart Auflösung, Bildrate und Schärfe ein. Im Screenshot ist die Übertragung inaktiv und die Netzwerkadresse ausgeblendet.

[![Windows-Server mit Einstellungen für Auflösung, Bitrate, Schärfe und Ton](../../docs/imagenes/de/servidor-windows.png)](../../docs/imagenes/de/servidor-windows.png)

Tippe unter Android zum Koppeln per WLAN auf **QR-Code des PCs scannen**. Hier kannst du auch den Viewer öffnen oder 6DoF testen. Der Screenshot zeigt AuraVR 0.4.9 in einem Android-Emulator.

<p align="center">
  <a href="../../docs/imagenes/de/conexion-android.png"><img src="../../docs/imagenes/de/conexion-android.png" width="320" alt="Android-Startbildschirm mit WLAN-Kopplung, Viewer und 6DoF-Steuerung"></a>
</p>

<a name="start"></a>

## Schnellstart

1. Lade die Windows-ZIP-Datei herunter und entpacke sie. Starte `AuraVR.Server.exe` im entpackten Ordner. Nach einem lokalen Build liegt die Datei unter `dist\AuraVR`.
2. Schließe SteamVR und wähle unter **Video und Aufnahme** die Auflösung. Für UHD wähle **3840 × 2160 (4K UHD)**. Starte beim ersten 4K-Test mit 30 FPS.
3. Klicke unter **SteamVR und Protokoll** auf **AuraVR-Treiber aktivieren** und dann auf **Server und SteamVR starten**. Wähle bei der SteamVR-Raumeinrichtung die Option für das Spielen im Stehen. Du kannst danach im Sitzen spielen.
4. Wähle für die App unter Windows **QR-Code für Android**. Tippe auf dem Handy auf **QR-Code des PCs scannen** und dann **VR starten**. Lege es quer in die Brille. Für den Webviewer wähle unter Windows stattdessen **QR-Code für Browser**.
5. Starte das Spiel in Steam. Tippe auf das Display, um Auflösung, Codec und FPS zu prüfen. Mit **Vorigen Treiber wiederherstellen** wechselst du zur bisherigen Brille zurück.

## Smartphone verbinden

Solange der Server läuft, ist der Stream im lokalen Netzwerk erreichbar. Nutze ein vertrauenswürdiges Netzwerk.

- **QR-Code der App** — Die App prüft den Fingerabdruck des PC-Zertifikats. Scanne nach jedem Serverneustart den neuen Code. Prüfe bei Abweichungen vor dem erneuten Koppeln, ob die Adresse zum Netz des Smartphones gehört. Gib weder Code noch Link weiter.
- **WLAN oder USB-Tethering** — Wähle die passende Netzwerkschnittstelle in AuraVR und öffne den HTTPS-Link des QR-Codes. Für Gyroskop und WebCodecs verlangt der Browser einen sicheren Kontext. Der Server nutzt ein lokales Zertifikat. Meldet der Browser die Seite weiterhin als unsicher, probiere den ADB-Tunnel.
- **USB mit ADB unter Android** — Installiere [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), schließe das Smartphone an, aktiviere und bestätige USB-Debugging und klicke auf **USB (ADB)**. Öffne `http://localhost:8080` auf dem Smartphone. Der Tunnel verwendet dessen eigenen `localhost` ohne das HTTPS-Zertifikat des lokalen Netzes.

### QR-Kopplung unter Windows testen

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` prüft über den HTTPS-Server von AuraVR und einen privaten Windows-Kanal das Zertifikat, den API-Zugriff und die WebSocket-Kommunikation. Ein falscher Fingerabdruck und ein ungültiger Sitzungsschlüssel müssen abgewiesen werden.

Um auch die TCP-Verbindung des PCs zu prüfen, schließe den Server, kompiliere die native Komponente und führe den Befehl im Projektstamm aus.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Schlägt nur der Netzwerktest fehl, probiere den aktuellen QR-Code auf dem Smartphone. Wenn eine Zwischenstelle das HTTPS-Zertifikat neu signiert, ändert sich der Fingerabdruck. AuraVR muss die Verbindung dann ablehnen. Prüfe die Kopplung immer auch auf dem Smartphone.

## Spieleinstellungen

- **Direktes SteamVR** — Der Treiber sendet ein Stereobild des Compositors. **3840 × 2160** gilt für beide Augen zusammen, also **1920 × 2160** pro Auge. Starte SteamVR nach Änderungen an Auflösung, Bildfrequenz, Sichtfeld oder Renderskalierung über AuraVR neu.
- **Spiele ohne VR** — Wähle Monitor oder Fenster. Du kannst das Bild für beide Augen duplizieren, Tiefe durch horizontalen Versatz simulieren oder eine Side-by-Side-Quelle (SBS) beibehalten. Die Ausgabeauflösung skaliert das Bild. Die Fensteraufnahme funktioniert am besten im Fenstermodus oder im randlosen Modus.
- **Videocodecs** — Build 0.4.8 ergänzt H.264 und JPEG um HEVC (H.265) und AV1. Aktualisiere Server und APK oder öffne den Webviewer des neuen Servers per HTTPS.
- **Kompatibilität** — Beginne mit H.264 und teste HEVC, wenn beide Geräte es unterstützen. Vergleiche vor dem Spielen mit AV1 die FPS und die Kodierzeit. Der PC braucht einen Encoder für Windows Media Foundation, der Viewer einen passenden WebCodecs-Decoder. Alle Viewer teilen sich einen Stream. Bei Fehlern oder fehlender Unterstützung versucht AuraVR H.264 und dann JPEG. Server und Viewer-Statistik zeigen den aktiven Codec.
- **Qualität** — Für H.264, HEVC und AV1 sind 10–250 Mbps einstellbar. Teste **Headset-Einstellungen → Farbverläufe glätten** bei Himmel und dunklen Szenen. Der Filter funktioniert auch mit JPEG, das einen eigenen Regler **JPEG-Qualität (%)** hat.
- **Shinecon SC-G06** — Wähle auf dem PC **Linsen und Tracking → Headset-Profil → Shinecon SC-G06**. Das Profil basiert auf dem Optik-QR-Code des Herstellers. Gib auf dem Smartphone unter **Headset-Einstellungen** die Bildschirmdiagonale an. Die Voreinstellung von 6,67 Zoll entspricht dem POCO X6 Pro. [Shinecon-Profil](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Optik** — Stelle Linsenprofil, Pupillenabstand, Skalierung und chromatische Aberration am PC ein. Auf dem Smartphone kannst du die Trackingmethode wechseln, die Linsenkorrektur abschalten und das Bild drehen.
- **Schärfe** — Stelle unter Windows **Schärfe** in **Video und Aufnahme** ein. Tippe auf dem Smartphone auf das Bild und dann auf **Schärfe** für einen eigenen Wert oder auf **PC-Einstellung**. Die Anzeige nennt die gerenderte Pixelgröße. **2712 × 1220 (POCO X6 Pro)** entspricht der Displayauflösung dieses Modells.
- **Steuerung** — Zentriere per Doppeltipp oder `Ctrl + Alt + R`. Mit `Ctrl + Alt + M` schaltest du die Gyroskop-Maus für Spiele ohne VR um. Verbinde in SteamVR AuraVR 2K zur Positionsmessung mit Android-Kamera und IMU.
- **Ton** — Aktiviere den PC-Ton, um die Standardausgabe von Windows zu übertragen. Tippe zum Abspielen auf **VR starten**.

<a name="gestures"></a>

## Kamera-Controller in SteamVR

1. Aktiviere auf dem PC **Kamera-Controller zulassen** unter **SteamVR und Protokoll** und starte SteamVR über AuraVR.
2. Tippe im verbundenen Viewer auf das Display und wähle **Hände**. Schalte die Rückkamera ein und erlaube den Zugriff. Nutze einen vertrauenswürdigen HTTPS-Link oder den USB-ADB-Tunnel.
3. Halte die Kamera frei und die Hände gut beleuchtet im Bild. Sind die Seiten vertauscht, wähle auf dem Handy **Linke und rechte Hand tauschen**.
4. Öffne **Kamera-Controller** auf dem Handy. Dort siehst du, welche Hände erkannt werden und welche Tasten beim Beugen und Strecken der Finger reagieren.
5. **Automatisch (wenn möglich Weitwinkel)** startet mit der normalen Rückkamera und nutzt das Ultraweitwinkel, falls der Browser es erkennt oder optischen Zoom unter 1× zulässt. Der Viewer zeigt das aktive Objektiv. Du kannst auch **Nur Standard-Rückkamera** oder ein nummeriertes Objektiv wählen. Das diagonale Weitwinkel-Sichtfeld ist beim POCO X6 Pro auf 120° voreingestellt. [Technische Daten](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Geste | SteamVR-Eingabe |
| --- | --- |
| Daumen und Zeigefinger zusammenführen | Abzug |
| Faust bilden oder bei klassischem Griff drei Finger beugen | Greifen |
| Daumen und Mittelfinger zusammenführen | X / A |
| Daumen und Ringfinger zusammenführen | Y / B |
| Daumen und kleinen Finger zusammenführen und die Hand bewegen | Joystick |
| Dabei Daumen und kleinen Finger zusammenhalten und den Zeigefinger beugen | Joystick-Klick |
| Links mit Zeige- und Mittelfinger eine halbe Sekunde ein V zeigen | Spielmenü |
| Rechts mit Zeige- und Mittelfinger eine halbe Sekunde ein V zeigen | System (SteamVR-Dashboard) |
| Daumen an die Basis des Zeigefingers legen | Kontakt mit der Daumenauflage |

Beide Controller arbeiten unabhängig. Verschwindet eine Hand, werden nur ihre Tasten freigegeben. Mit AuraVR 2K können die Controller Android-Kamerabilder und die zugehörige 6DoF-Pose zum Aufnahmezeitpunkt nutzen. Die Handtiefe bleibt eine Schätzung. Fehlt die automatische Belegung, weise die Aktionen der AuraVR-Controller in SteamVR zu.

<a name="tracking"></a>

## 6DoF-Kopftracking

### PC-Webcam und Smartphone-Gyroskop (experimentell)

1. Wähle unter Windows **SteamVR direkt → SteamVR und Protokoll → Körpertracking per Webcam**. Das Fenster nutzt Microsoft Edge WebView2 und ein lokales MediaPipe-Pose-Modell. Du kannst es vor dem Serverstart testen.
2. Klicke auf **Kamera starten** und erlaube den Zugriff. Stelle den Laptop waagerecht und fest auf. Schultern und Hüften müssen auch beim Hocken sichtbar bleiben. Im Bild sollte nur eine Person sein.
3. Gib den anfänglichen horizontalen Abstand der Kamera zum Oberkörper und die Strecke von der Schulter zur Hüfte auf derselben Seite in Zentimetern an. Die Vorgaben sind Beispiele. Stoppe gegebenenfalls ARCore / OpenVINS auf Android. Klicke auf **In 5 s zentrieren und in SteamVR verwenden**, schaue zum Laptop und bleib ruhig, bis XYZ-Werte erscheinen.
4. Bewege dich entlang jeder Achse um eine bekannte Strecke. Nach rechts steigt X, beim Hocken sinkt Y, beim Näherkommen sinkt Z. Drehe dich langsam auf der Stelle, auch mit dem Rücken zur Kamera. Bei starken Schwankungen oder Aussetzern prüfe Bildausschnitt, Licht und Maße.
5. Lass das Fenster offen, verbinde die Brille und zentriere mit Blick zum Laptop per Doppeltipp oder `Ctrl + Alt + R`. Für ARCore / OpenVINS klicke auf **Stoppen** und starte das Tracking auf Android erneut. Die Kalibrierdateien bleiben unabhängig von der Webcam.

Das Smartphone misst die Drehung. Die Webcam schätzt die Bewegung aus der Mitte zwischen den Schultern und der sichtbaren Rumpfgröße. Seitliches Drehen, Neigen oder verdeckte Hüften können die Tiefenschätzung stören oder das Tracking unterbrechen. Fehlt der Oberkörper, behält AuraVR die letzte Position bei und nutzt weiter das Gyroskop. Das Fenster zeigt den Verlust an. Die Bewegung setzt allmählich wieder ein. Die Bilder bleiben auf dem PC.

#### Arme und Beine in SteamVR

Lass **Arme und Beine in SteamVR** aktiviert. Tritt zurück, bis Füße und erhobene Hände ins Bild passen. Links ist in der Vorschau grün, rechts violett. Teste beide Arme und Beine einzeln, bevor du die Brille aufsetzt.

Der PC speichert Kamera, beide Maße und die Einstellung für Arme und Beine. Prüfe nach einem Ortswechsel den Abstand und zentriere zu Beginn jeder Sitzung neu.

Mit verbundener Brille meldet AuraVR sieben Körpertracker.

- **Taille** — `AURAVR-waist`
- **Ellbogen** — `left_elbow` / `right_elbow`
- **Knie** — `left_knee` / `right_knee`
- **Füße** — `left_foot` / `right_foot`

Wenn **Hände** aktiviert ist, steuert das Smartphone Tiefe, Drehung und Gesten jeder erkannten Hand vollständig. **Links** und **Rechts** zeigen die jeweilige Quelle. Verschwindet eine Hand, werden ihre Tasten freigegeben. Nach mehreren fehlenden Bildern kann die Webcam den Controller bewegen, bis das Handy die Hand wieder sieht. Der andere Controller bleibt unabhängig.

Aktiviere **Hände nur per Smartphone**, um diese Übergabe zu verhindern und das Körpertracking beizubehalten. Verliert das Handy eine Hand, endet deren Tracking nach kurzer Pause. Der PC speichert diese Wahl.

Starte SteamVR nach einem Windows-Treiberupdate neu. Unterstützt ein Spiel Ganzkörpertracking (FBT), aktiviere es, kalibriere den Avatar und weise bei Bedarf die obigen Kennungen zu. Das Spiel bestimmt, was animiert wird. Eine einzelne Kamera kann Tiefe und Ausrichtung der Gliedmaßen nur schätzen.

### ARCore & OpenVINS unter Android

**[ARCore](https://developers.google.com/ar/devices)** · Nutze die Smartphone-Kamera ohne Webcam oder Kalibrierungsdateien. 6DoF-Tracking → ARCore → Tracking auf diesem Gerät testen

**OpenVINS** · AuraVR 2K kombiniert mit OpenVINS Rückkamera, Beschleunigungssensor und Gyroskop. Scanne den Verbindungs-QR-Code in der App für WLAN. 6DoF erfordert eine gültige Kamera-IMU-Kalibrierung für das Gerät und die Aufnahmeeinstellungen. Miss und speichere den Kamera-Augen-Versatz mit eingesetztem Smartphone separat. [Einrichtung, Kalibrierung und Tests](../../docs/seguimiento-6dof.md)

Unter Windows steuert **Positionstracking (6DoF)** in **SteamVR und Protokoll** ARCore / OpenVINS während der Sitzung. Auf Android zeigt **VR-Ansicht öffnen** das Spiel in der App mit oder ohne 6DoF. Chrome bleibt verfügbar.

Stereoaufnahme mit zwei Kameras wird für eine spätere Version untersucht. [Camera2-Bericht zum POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Kompilieren

Verwende Windows x64 mit dem .NET 10 SDK und Zig. Das Skript nutzt Zig aus `.buildtools`, sofern vorhanden.

```powershell
.\build.ps1
```

Die Ausgabe liegt in `dist\AuraVR`. Installiere zum Ausführen die Laufzeitumgebungen **.NET 10 Desktop** und **ASP.NET Core 10** unter Windows x64.

<a name="license"></a>

## Lizenz

Der eigene Code von AuraVR steht unter der [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`). Du darfst ihn nutzen, untersuchen, ändern und weitergeben. Wenn du einen Build verteilst, behalte die Hinweise bei und stelle den zugehörigen Quellcode gemäß GPLv3 bereit.

[Hinweise zu Drittanbietern und WebView2-Erlaubnis](../../THIRD-PARTY-NOTICES.md) · [Android-Buildanleitung](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · **Deutsch** · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
