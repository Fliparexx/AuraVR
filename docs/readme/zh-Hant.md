<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · <strong>繁體中文</strong>

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

<strong>用電腦跑遊戲，讓手機變成 VR 頭戴裝置。</strong>

<strong>下載 · v0.4.9</strong> &nbsp; [更新說明](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [所有版本](https://github.com/Fliparexx/AuraVR/releases)

[![Windows 伺服器 x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android 應用程式 ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[畫面截圖](#screenshots) · [快速上手](#start) · [手勢操作](#gestures) · [網路攝影機與 6DoF](#tracking) · [建置](#build) · [授權條款](#license)

</div>

掃描 AuraVR 的 QR 碼，把手機裝進 Cardboard 頭戴裝置，再啟動 SteamVR 遊戲。Windows 會透過 Wi-Fi 傳送立體影像和音訊。你也可以串流整個螢幕或單一視窗，在虛擬大螢幕上玩遊戲。

| 🎮 畫面 | 🖐️ 雙手 | 🧭 頭部追蹤 |
| --- | --- | --- |
| 選擇 H.264、HEVC 或 AV1，調整最高達 4K 的解析度、位元速率和銳度。 | 後置相機把每隻手分別當作一個獨立控制器。拇指和食指捏合即可射擊，握拳即可抓取。 | 手機陀螺儀偵測旋轉。要追蹤位移，可以使用電腦網路攝影機，或使用已正確完成相機與 IMU 校正的 OpenVINS。 **[ARCore](https://developers.google.com/ar/devices)** · 使用手機相機，無需電腦攝影機或校正檔案。 |

## 介面語言

伺服器、Android 應用程式和網頁檢視器均支援上面列出的 12 種語言。首次執行時優先使用系統語言，如果沒有對應的翻譯，則使用英語。

- <strong>Windows</strong> — 在 AuraVR 2K 標題下方選擇語言。如果電腦網路攝影機面板已開啟，請關閉後重新開啟。
- <strong>Android</strong> — 在首頁輕觸 🌐。內建檢視器使用與應用程式相同的語言。
- <strong>瀏覽器</strong> — 在啟動畫面選擇語言。瀏覽器會記住你的選擇。

翻譯可離線使用。部分內容由機器翻譯產生。[回報語意不清的文字](https://github.com/Fliparexx/AuraVR/issues)時，請註明語言和所在頁面。

<a name="screenshots"></a>

## 畫面截圖

在 Windows 上，先選擇解析度、影格率和銳度，再啟動伺服器。下圖展示的是尚未開始傳輸的影片面板，網路位址已隱藏。

[![Windows 伺服器的解析度、位元速率、銳度和音訊設定](../../docs/imagenes/zh-Hant/servidor-windows.png)](../../docs/imagenes/zh-Hant/servidor-windows.png)

在 Android 上輕觸「<strong>掃描電腦上的二維碼</strong>」即可透過 Wi-Fi 配對。也可以從這裡開啟檢視器或測試 6DoF 追蹤。下圖是 Android 模擬器中的 AuraVR 0.4.9。

<p align="center">
  <a href="../../docs/imagenes/zh-Hant/conexion-android.png"><img src="../../docs/imagenes/zh-Hant/conexion-android.png" width="320" alt="Android 首頁的 Wi-Fi 配對、檢視器和 6DoF 控制元件"></a>
</p>

<a name="start"></a>

## 快速上手

1. 下載並解壓縮 Windows 版 ZIP 檔案，在解壓縮後的資料夾中執行 `AuraVR.Server.exe`。自行建置的執行檔位於 `dist\AuraVR`。
2. 關閉 SteamVR，在「<strong>影片與捕獲</strong>」中選擇解析度。要使用 UHD，請選 <strong>3840 × 2160 (4K UHD)</strong>。首次嘗試 4K 時建議從 30 FPS 開始。
3. 進入「<strong>SteamVR 與日誌</strong>」，依次點選「<strong>啟用 AuraVR 驅動</strong>」和「<strong>啟動伺服器和 SteamVR</strong>」。如果 SteamVR 要求設定房間，請選擇僅站立模式。之後可以坐著玩。
4. 使用應用程式時，請在 Windows 上選擇「<strong>Android 應用二維碼</strong>」。在手機上依次輕觸「<strong>掃描電腦上的二維碼</strong>」和「<strong>進入 VR</strong>」，將手機橫向裝入頭戴裝置。如果使用瀏覽器，請在 Windows 上改選「<strong>瀏覽器二維碼</strong>」。
5. 從 Steam 啟動遊戲。輕觸手機螢幕即可檢視實際收到的解析度、編碼格式和影格率。選擇「<strong>恢復原驅動</strong>」可切換回原來的頭戴裝置。

## 連接手機

伺服器執行期間，區域網路內的裝置可以存取影音串流。請使用信任的網路。

- <strong>應用程式的 QR 碼</strong> — 應用程式會核對電腦憑證的指紋。每次重新啟動伺服器後，請掃描新的 QR 碼。如果指紋不符，先確認所選位址與手機位於同一個網路，再重新配對。請勿分享 QR 碼或連結。
- <strong>Wi-Fi 或 USB 網路共享</strong> — 在 AuraVR 中選擇對應的網路介面，開啟QR 碼中的 HTTPS 連結。瀏覽器需要安全的執行環境才能使用陀螺儀和 WebCodecs。伺服器使用本機憑證。如果瀏覽器仍提示頁面不安全，可以嘗試 Android 的 ADB 隧道。
- <strong>Android USB ADB</strong> — 安裝 [Platform-Tools](https://developer.android.com/tools/releases/platform-tools)，連接手機，開啟 USB 除錯並授權，然後點選「<strong>USB (ADB)</strong>」。在手機上開啟 `http://localhost:8080`。隧道透過手機自身的 `localhost` 連線，無需使用區域網路的 HTTPS 憑證。

### 在 Windows 上測試 QR 碼配對

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` 使用 AuraVR 的 HTTPS 伺服器和 Windows 專用通道檢查憑證、API 存取和 WebSocket 訊息收發，同時驗證錯誤的憑證指紋和無效的工作階段金鑰會被拒絕。

如果還想測試電腦的 TCP 連線，請關閉伺服器，編譯原生元件，然後在專案根目錄執行以下命令。

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

如果只有網路測試失敗，請用手機掃描目前的 QR 碼。中間裝置重新簽發 HTTPS 憑證會改變指紋，AuraVR 必須拒絕這種連線。請務必在手機上實際驗證配對。

## 遊戲設定

- <strong>SteamVR 直連</strong> — 驅動程式傳送合成器產生的立體畫面。<strong>3840 × 2160</strong> 是雙眼合計的解析度，單眼為 <strong>1920 × 2160</strong>。調整頭戴裝置解析度、更新率、視角或算繪比例後，請從 AuraVR 重新啟動 SteamVR。
- <strong>普通遊戲</strong> — 選擇螢幕或視窗。可以為雙眼複製同一畫面，透過水平偏移模擬深度，或保留原始左右並排（SBS）畫面。輸出解析度決定擷取畫面的縮放大小。擷取視窗時建議使用視窗模式或無邊框模式。
- <strong>影片編碼</strong> — 從組建版本 0.4.8 開始，除了 H.264 和 JPEG，還支援 HEVC（H.265）和 AV1。請同時更新伺服器和 APK，或透過 HTTPS 開啟新版伺服器的網頁檢視器。
- <strong>相容性</strong> — 先試 H.264。如果兩端都支援，再試 HEVC。用 AV1 玩遊戲前請比較影格率和編碼耗時。電腦需要 Windows Media Foundation 編碼器，檢視器需要相容的 WebCodecs 解碼器。所有檢視器共用同一影音串流。如果編碼失敗或某個檢視器不支援，AuraVR 會依次嘗試 H.264 和 JPEG。伺服器面板和檢視器的統計資訊會顯示實際編碼格式。
- <strong>畫質</strong> — H.264、HEVC 和 AV1 的目標位元速率範圍是 10–250 Mbps。可以在天空或暗部場景下對比「<strong>頭顯設定 → 平滑漸變</strong>」的效果。該濾鏡也適用於 JPEG，壓縮品質可透過「<strong>JPEG 質量 (%)</strong>」個別調整。
- <strong>Shinecon SC-G06</strong> — 在電腦上選擇「<strong>鏡片與追蹤 → 頭顯配置 → Shinecon SC-G06</strong>」。此設定檔使用廠商提供的光學 QR 碼。在手機的「<strong>頭顯設定</strong>」中輸入螢幕實際對角線尺寸。預設值 6.67 吋對應 POCO X6 Pro。 [Shinecon 光學設定檔](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- <strong>光學設定</strong> — 在電腦上調整鏡片設定檔、瞳距、縮放和色差。在手機上可以更換追蹤方式、關閉鏡片校正或旋轉畫面。
- <strong>銳度</strong> — 在 Windows 的「<strong>影片與捕獲</strong>」中設定「<strong>銳度</strong>」。在手機上輕觸畫面，再輕觸「<strong>銳度</strong>」設定本機數值，或選擇「<strong>使用電腦設定</strong>」。面板會顯示實際算繪的畫素尺寸。預設 <strong>2712 × 1220 (POCO X6 Pro)</strong> 與該手機的螢幕解析度一致。
- <strong>操作</strong> — 輕觸兩次或按 `Ctrl + Alt + R` 重新置中。在普通遊戲中按 `Ctrl + Alt + M` 切換陀螺儀滑鼠。使用 SteamVR 時，連線 AuraVR 2K 即可透過 Android 的攝影機和 IMU 追蹤位置。
- <strong>音訊</strong> — 開啟電腦音訊傳輸即可傳送 Windows 預設輸出的聲音。輕觸「<strong>進入 VR</strong>」開始播放。

<a name="gestures"></a>

## 在 SteamVR 中用攝影機模擬控制器

1. 在電腦的「<strong>SteamVR 與日誌</strong>」中勾選「<strong>允許攝像頭手勢控制</strong>」，然後從 AuraVR 啟動 SteamVR。
2. 在已連線的手機檢視器中輕觸螢幕，輕觸「<strong>雙手</strong>」。開啟後置相機並允許存取。請使用信任的 HTTPS 連結或 USB ADB 隧道。
3. 不要遮擋攝影機。讓手保持在鏡頭範圍內，並保證光線充足。左右顛倒時，在手機上選擇「<strong>交換左右手</strong>」。
4. 在手機上開啟「<strong>攝像頭手勢控制</strong>」，檢視目前的能辨識到哪隻手，以及彎曲和鬆開手指時觸發的按鍵。
5. 「<strong>自動（優先使用廣角）</strong>」先開啟普通後置相機。如果瀏覽器能辨識超廣角鏡頭或支援低於 1× 的光學變焦，就會使用超廣角。檢視器會顯示實際鏡頭。也可以選擇「<strong>僅使用標準後置攝像頭</strong>」或按編號指定鏡頭。POCO X6 Pro 廣角鏡頭的預設對角視角為 120°。 [手機規格](https://www.mi.com/global/product/poco-x6-pro/specs/)

| 手勢 | SteamVR 輸入 |
| --- | --- |
| 拇指與食指捏合 | 扳機 |
| 握拳，或在啟用經典抓握時彎曲三根手指 | 抓握 |
| 拇指與中指捏合 | X / A |
| 拇指與無名指捏合 | Y / B |
| 拇指與小指捏合並移動手掌 | 搖桿 |
| 保持拇指與小指捏合，同時彎曲食指 | 按下搖桿 |
| 左手食指和中指擺出 V 字並保持半秒 | 遊戲選單 |
| 右手食指和中指擺出 V 字並保持半秒 | 系統（SteamVR 面板） |
| 拇指放在食指根部 | 觸控拇指託 |

兩個控制器各自獨立運作。某隻手離開畫面時，只會放開該手的按鍵。啟用 AuraVR 2K 後，控制器可使用 Android 相機的影格和拍攝時的 6DoF 位置與方向。手部深度仍為估計值。如果遊戲未自動指派按鍵，可在 SteamVR 的控制器設定中為 AuraVR 控制器綁定操作。

<a name="tracking"></a>

## 6DoF 頭部追蹤

### 電腦網路攝影機與手機陀螺儀（實驗功能）

1. 在 Windows 上選擇「<strong>SteamVR 直連 → SteamVR 與日誌 → 用電腦攝像頭追蹤身體</strong>」。面板使用 Microsoft Edge WebView2 和本機 MediaPipe Pose 模型。在啟動伺服器之前即可測試。
2. 點選「<strong>啟用攝像頭</strong>」並授權。把筆記型電腦水平固定，使你下蹲時肩膀和髖部仍在畫面內。畫面中只能有一個人。
3. 以公分為單位輸入攝影機到軀幹的初始水平距離，以及同側肩膀到髖部的長度。預設值僅作範例。如果 Android 上的 ARCore / OpenVINS 正在執行，請先停止追蹤。點選「<strong>5 秒後重新居中並用於 SteamVR</strong>」，面對筆記型電腦並保持靜止，直到出現 XYZ 數值。
4. 沿每個軸移動一段已知距離。向右移動時 X 增大，下蹲時 Y 減小，靠近攝影機時 Z 減小。原地慢慢轉身，也試試背對鏡頭。如果數值跳動明顯或追蹤中斷，請檢查取景、光線和測量值。
5. 保持面板開啟，連接頭戴裝置。面對筆記型電腦，輕觸螢幕兩下或按 `Ctrl + Alt + R` 重新置中。要切回 ARCore / OpenVINS，請在面板中點選「<strong>停止</strong>」，然後在 Android 上重新啟動追蹤。校正檔案與電腦網路攝影機設定互相獨立。

手機測量旋轉。攝影機根據雙肩中點和軀幹在畫面中的大小估計位移。側身、傾斜或遮擋髖部可能影響深度或中斷追蹤。看不到軀幹時，AuraVR 會保持最後的位置並繼續使用陀螺儀。面板會提示追蹤遺失，重新偵測到身體後，畫面會逐漸跟上動作。影像在電腦本機處理。

#### 在 SteamVR 中追蹤手臂和腿部

保持「<strong>在 SteamVR 中追蹤手臂和腿</strong>」開啟。向後退，直到腳和舉起的手都在畫面內。預覽中左側為綠色，右側為紫色。戴上頭戴裝置前，分別測試每條手臂和腿。

電腦會記住攝影機、兩項測量值和四肢追蹤設定。換位置後檢查距離，每次開始時重新置中。

連接頭戴裝置後，AuraVR 向 SteamVR 提供七個身體追蹤器。

- <strong>腰部</strong> — `AURAVR-waist`
- <strong>肘部</strong> — `left_elbow` / `right_elbow`
- <strong>膝蓋</strong> — `left_knee` / `right_knee`
- <strong>腳部</strong> — `left_foot` / `right_foot`

啟用「<strong>雙手</strong>」後，手機會完全控制每隻偵測到的手的深度、旋轉和手勢。「<strong>左手</strong>」和「<strong>右手</strong>」顯示各控制器的訊號來源。某隻手離開畫面時，系統會放開該手的按鍵。若連續幾個影格都沒偵測到，網路攝影機可暫時接管這個控制器的位置，直到手機再次偵測到這隻手。另一隻手不受影響。

開啟「<strong>僅用手機追蹤雙手</strong>」即可禁止控制器切換來源，同時保留電腦網路攝影機的身體追蹤。如果手機看不到某隻手，該控制器會在短暫延遲後停止追蹤。電腦會記住此設定。

更新 Windows 驅動程式後重新啟動 SteamVR。如果遊戲支援全身追蹤（FBT），請啟用該功能，按提示校正虛擬化身，並在需要時指派上述追蹤器識別碼。各遊戲自行決定哪些部位會動。單一攝影機只能估算四肢的深度和方向。

### Android 上的 ARCore & OpenVINS

**[ARCore](https://developers.google.com/ar/devices)** · 使用手機相機，無需電腦攝影機或校正檔案。 6DoF 追蹤 → ARCore → 在此手機上測試追蹤

**OpenVINS** · AuraVR 2K 使用 OpenVINS 整合後置相機、加速度計和陀螺儀的資料。在應用程式中掃描連線用的 QR 碼即可透過 Wi-Fi 使用。6DoF 需要符合手機與擷取設定的相機和 IMU 校正資料。請把手機裝進頭戴裝置，再另外測量並儲存相機相對於雙眼的偏移量。 [安裝、校正與測試](../../docs/seguimiento-6dof.md)

Windows「<strong>SteamVR 與日誌</strong>」中的「<strong>位置追蹤 (6DoF)</strong>」可在使用過程中控制 ARCore / OpenVINS。在 Android 上，無論是否啟用 6DoF，都可透過「<strong>開啟 VR 檢視</strong>」在應用程式內檢視遊戲。也可以使用 Chrome。

使用兩部相機擷取立體影像的功能仍在研究中，供未來版本參考。 [POCO X6 Pro 的 Camera2 報告](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## 建置

請使用 Windows x64、.NET 10 SDK 和 Zig。如果 `.buildtools` 中有 Zig，指令碼會優先使用該副本。

```powershell
.\build.ps1
```

建置結果位於 `dist\AuraVR`。請先在 Windows x64 上安裝 <strong>.NET 10 Desktop</strong> 和 <strong>ASP.NET Core 10</strong> 執行階段，再啟動伺服器。

<a name="license"></a>

## 授權條款

AuraVR 自有程式碼採用 [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`) 授權條款。你可以使用、研究、修改和分享程式碼。散布編譯好的程式時，請保留相關聲明，並依 GPLv3 條款提供對應的原始碼。

[第三方聲明與 WebView2 附加許可](../../THIRD-PARTY-NOTICES.md) · [Android 建置說明](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · <strong>繁體中文</strong>

</div>
