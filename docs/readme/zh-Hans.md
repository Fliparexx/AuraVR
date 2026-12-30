<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · <strong>简体中文</strong> · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

<strong>电脑运行游戏，手机变成 VR 头显。</strong>

<strong>下载 · v0.4.9</strong> &nbsp; [更新说明](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [所有版本](https://github.com/Fliparexx/AuraVR/releases)

[![Windows 服务器 x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android 应用 ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[界面截图](#screenshots) · [快速上手](#start) · [手势操作](#gestures) · [电脑摄像头与 6DoF](#tracking) · [构建](#build) · [许可证](#license)

</div>

扫描 AuraVR 二维码，把手机装入 Cardboard 头显，再启动 SteamVR 游戏。Windows 通过 Wi-Fi 传输立体画面和音频。你也可以分享整个显示器或单个窗口，在虚拟大屏上玩游戏。

| 🎮 画面 | 🖐️ 双手 | 🧭 头部追踪 |
| --- | --- | --- |
| 选择 H.264、HEVC 或 AV1，调整最高达 4K 的分辨率、码率和锐度。 | 后置摄像头把每只手分别当作一个独立手柄。拇指和食指捏合即可射击，握拳即可抓取。 | 手机陀螺仪检测旋转。要追踪位移，可以使用电脑摄像头，或使用已正确完成相机与 IMU 标定的 OpenVINS。 **[ARCore](https://developers.google.com/ar/devices)** · 使用手机摄像头，无需电脑摄像头或校准文件。 |

## 界面语言

服务器、Android 应用和网页查看器均支持上面列出的 12 种语言。首次运行时优先使用系统语言，如果没有对应的翻译，则使用英语。

- <strong>Windows</strong> — 在 AuraVR 2K 标题下方选择语言。如果电脑摄像头面板已打开，请关闭后重新打开。
- <strong>Android</strong> — 在首页点按 🌐。内置查看器使用与应用相同的语言。
- <strong>浏览器</strong> — 在启动页面选择语言。浏览器会记住你的选择。

翻译可离线使用。部分内容由机器翻译生成。[反馈看不懂的文字](https://github.com/Fliparexx/AuraVR/issues)时，请注明语言和所在页面。

<a name="screenshots"></a>

## 界面截图

在 Windows 上，先选择分辨率、帧率和锐度，再启动服务器。下图展示的是尚未开始传输的视频面板，网络地址已隐藏。

[![Windows 服务器的分辨率、码率、锐度和音频设置](../../docs/imagenes/zh-Hans/servidor-windows.png)](../../docs/imagenes/zh-Hans/servidor-windows.png)

在 Android 上点按「<strong>扫描电脑上的二维码</strong>」即可通过 Wi-Fi 配对。也可以从这里打开查看器或测试 6DoF 追踪。下图是 Android 模拟器中的 AuraVR 0.4.9。

<p align="center">
  <a href="../../docs/imagenes/zh-Hans/conexion-android.png"><img src="../../docs/imagenes/zh-Hans/conexion-android.png" width="320" alt="Android 首页的 Wi-Fi 配对、查看器和 6DoF 控件"></a>
</p>

<a name="start"></a>

## 快速上手

1. 下载并解压 Windows ZIP 文件，在解压目录中运行 `AuraVR.Server.exe`。自行构建的可执行文件位于 `dist\AuraVR`。
2. 关闭 SteamVR，在「<strong>视频与捕获</strong>」中选择分辨率。要使用 UHD，请选 <strong>3840 × 2160 (4K UHD)</strong>。首次尝试 4K 时建议从 30 FPS 开始。
3. 进入「<strong>SteamVR 与日志</strong>」，依次点击「<strong>启用 AuraVR 驱动</strong>」和「<strong>启动服务器和 SteamVR</strong>」。如果 SteamVR 要求设置房间，请选择仅站立模式。之后可以坐着玩。
4. 使用应用时，请在 Windows 上选择「<strong>Android 应用二维码</strong>」。在手机上依次点按「<strong>扫描电脑上的二维码</strong>」和「<strong>进入 VR</strong>」，将手机横向装入头显。如果使用浏览器，请在 Windows 上改选「<strong>浏览器二维码</strong>」。
5. 从 Steam 启动游戏。轻触手机屏幕即可查看实际收到的分辨率、编码格式和帧率。选择「<strong>恢复原驱动</strong>」可切换回原来的头显。

## 连接手机

服务器运行期间，局域网内的设备可以访问视频流。请使用可信网络。

- <strong>应用二维码</strong> — 应用会核对电脑证书的指纹。每次重启服务器后，请扫描新的二维码。如果指纹不匹配，先确认所选地址属于手机所在的网络，再重新配对。请勿分享二维码或链接。
- <strong>Wi-Fi 或 USB 网络共享</strong> — 在 AuraVR 中选择对应的网络接口，打开二维码中的 HTTPS 链接。浏览器需要安全上下文才能使用陀螺仪和 WebCodecs。服务器使用本地证书。如果浏览器仍提示页面不安全，可以尝试 Android 的 ADB 隧道。
- <strong>Android USB ADB</strong> — 安装 [Platform-Tools](https://developer.android.com/tools/releases/platform-tools)，连接手机，开启 USB 调试并授权，然后点击「<strong>USB (ADB)</strong>」。在手机上打开 `http://localhost:8080`。隧道通过手机自身的 `localhost` 连接，无需使用局域网的 HTTPS 证书。

### 在 Windows 上测试二维码配对

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` 使用 AuraVR 的 HTTPS 服务器和 Windows 专用通道检查证书、API 访问和 WebSocket 消息收发，同时验证错误的证书指纹和无效的会话密钥会被拒绝。

如果还想测试电脑的 TCP 连接，请关闭服务器，编译原生组件，然后在项目根目录执行以下命令。

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

如果只有网络测试失败，请用手机扫描当前二维码。中间设备重新签发 HTTPS 证书会改变指纹，AuraVR 必须拒绝这种连接。请务必在手机上实际验证配对。

## 游戏设置

- <strong>SteamVR 直连</strong> — 驱动程序发送合成器生成的立体画面。<strong>3840 × 2160</strong> 是双眼合计的分辨率，单眼为 <strong>1920 × 2160</strong>。调整头显分辨率、刷新率、视场角或渲染比例后，请从 AuraVR 重启 SteamVR。
- <strong>普通游戏</strong> — 选择显示器或窗口。可以为双眼复制同一画面，通过水平偏移模拟深度，或保留原始左右并排（SBS）画面。输出分辨率决定采集画面的缩放大小。捕获窗口时建议使用窗口模式或无边框模式。
- <strong>视频编码</strong> — 从构建版本 0.4.8 开始，除了 H.264 和 JPEG，还支持 HEVC（H.265）和 AV1。请同时更新服务器和 APK，或通过 HTTPS 打开新版服务器的网页查看器。
- <strong>兼容性</strong> — 先试 H.264。如果两端都支持，再试 HEVC。用 AV1 玩游戏前请比较帧率和编码耗时。电脑需要 Windows Media Foundation 编码器，查看器需要兼容的 WebCodecs 解码器。所有查看器共用同一视频流。如果编码失败或某个查看器不支持，AuraVR 会依次尝试 H.264 和 JPEG。服务器面板和查看器的统计信息会显示实际编码格式。
- <strong>画质</strong> — H.264、HEVC 和 AV1 的目标码率范围是 10–250 Mbps。可以在天空或暗部场景下对比「<strong>头显设置 → 平滑渐变</strong>」的效果。该滤镜也适用于 JPEG，压缩质量可通过「<strong>JPEG 质量 (%)</strong>」单独调整。
- <strong>Shinecon SC-G06</strong> — 在电脑上选择「<strong>镜片与追踪 → 头显配置 → Shinecon SC-G06</strong>」。此配置使用厂商提供的光学二维码。在手机的「<strong>头显设置</strong>」中输入屏幕实际对角线尺寸。默认值 6.67 英寸对应 POCO X6 Pro。 [Shinecon 光学配置](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- <strong>光学设置</strong> — 在电脑上调整镜片配置、瞳距、缩放和色差。在手机上可以更换追踪方式、关闭镜片校正或旋转画面。
- <strong>锐度</strong> — 在 Windows 的「<strong>视频与捕获</strong>」中设置「<strong>锐度</strong>」。在手机上轻触画面，再点按「<strong>锐度</strong>」设置本地数值，或选择「<strong>使用电脑设置</strong>」。面板会显示实际渲染的像素尺寸。预设 <strong>2712 × 1220 (POCO X6 Pro)</strong> 与该手机的屏幕分辨率一致。
- <strong>操作</strong> — 轻触两次或按 `Ctrl + Alt + R` 重新居中。在普通游戏中按 `Ctrl + Alt + M` 切换陀螺仪鼠标。使用 SteamVR 时，连接 AuraVR 2K 即可通过 Android 的摄像头和 IMU 追踪位置。
- <strong>音频</strong> — 开启电脑音频传输即可发送 Windows 默认输出的声音。点按「<strong>进入 VR</strong>」开始播放。

<a name="gestures"></a>

## 在 SteamVR 中用摄像头模拟手柄

1. 在电脑的「<strong>SteamVR 与日志</strong>」中勾选「<strong>允许摄像头手势控制</strong>」，然后从 AuraVR 启动 SteamVR。
2. 在已连接的手机查看器中轻触屏幕，点按「<strong>双手</strong>」。开启后置摄像头并授予权限。请使用可信的 HTTPS 链接或 USB ADB 隧道。
3. 不要遮挡摄像头。让手保持在镜头范围内，并保证光线充足。左右颠倒时，在手机上选择「<strong>交换左右手</strong>」。
4. 在手机上打开「<strong>摄像头手势控制</strong>」，查看当前能识别到哪只手，以及弯曲和松开手指时触发的按键。
5. 「<strong>自动（优先使用广角）</strong>」先开启普通后置摄像头。如果浏览器能识别超广角镜头或支持低于 1× 的光学变焦，就会使用超广角。查看器会显示实际镜头。也可以选择「<strong>仅使用标准后置摄像头</strong>」或按编号指定镜头。POCO X6 Pro 广角镜头的默认对角视场角为 120°。 [手机规格](https://www.mi.com/global/product/poco-x6-pro/specs/)

| 手势 | SteamVR 输入 |
| --- | --- |
| 拇指与食指捏合 | 扳机 |
| 握拳，或在启用经典抓握时弯曲三根手指 | 抓握 |
| 拇指与中指捏合 | X / A |
| 拇指与无名指捏合 | Y / B |
| 拇指与小指捏合并移动手掌 | 摇杆 |
| 保持拇指与小指捏合，同时弯曲食指 | 按下摇杆 |
| 左手食指和中指摆出 V 字并保持半秒 | 游戏菜单 |
| 右手食指和中指摆出 V 字并保持半秒 | 系统（SteamVR 面板） |
| 拇指放在食指根部 | 触摸拇指托 |

两个手柄独立工作。丢失一只手时，只会松开该手的按键。启用 AuraVR 2K 后，手柄可以使用 Android 摄像头的图像帧和拍摄时刻对应的 6DoF 位姿。手部深度仍为估算值。如果游戏未自动分配按键，可在 SteamVR 的控制器设置中为 AuraVR 手柄绑定操作。

<a name="tracking"></a>

## 6DoF 头部追踪

### 电脑摄像头与手机陀螺仪（实验功能）

1. 在 Windows 上选择「<strong>SteamVR 直连 → SteamVR 与日志 → 用电脑摄像头追踪身体</strong>」。面板使用 Microsoft Edge WebView2 和本地 MediaPipe Pose 模型。在启动服务器之前即可测试。
2. 点击「<strong>启用摄像头</strong>」并授权。把笔记本电脑水平固定，使你下蹲时肩膀和髋部仍在画面内。画面中只能有一个人。
3. 以厘米为单位输入摄像头到躯干的初始水平距离，以及同侧肩膀到髋部的长度。默认值仅作示例。如果 Android 上的 ARCore / OpenVINS 正在运行，请先停止追踪。点击「<strong>5 秒后重新居中并用于 SteamVR</strong>」，面对笔记本电脑保持静止，直到出现 XYZ 数值。
4. 沿每个轴移动一段已知距离。向右移动时 X 增大，下蹲时 Y 减小，靠近摄像头时 Z 减小。原地慢慢转身，也试试背对镜头。如果数值跳动明显或追踪中断，请检查取景、光线和测量值。
5. 保持面板打开，连接头显。面对笔记本电脑，双击屏幕或按 `Ctrl + Alt + R` 重新居中。要切回 ARCore / OpenVINS，请在面板中点击「<strong>停止</strong>」，然后在 Android 上重新启动追踪。标定文件与电脑摄像头设置互相独立。

手机测量旋转。摄像头根据双肩中点和躯干在画面中的大小估计位移。侧身、倾斜或遮挡髋部可能影响深度或中断追踪。看不到躯干时，AuraVR 会保持最后的位置并继续使用陀螺仪。面板会提示追踪丢失，重新识别后会逐渐恢复运动。图像在电脑本地处理。

#### 在 SteamVR 中追踪手臂和腿部

保持「<strong>在 SteamVR 中追踪手臂和腿</strong>」开启。向后退，直到脚和举起的手都在画面内。预览中左侧为绿色，右侧为紫色。戴上头显前，分别测试每条手臂和腿。

电脑会记住摄像头、两项测量值和四肢追踪设置。换位置后检查距离，每次开始时重新居中。

连接头显后，AuraVR 向 SteamVR 提供七个身体追踪器。

- <strong>腰部</strong> — `AURAVR-waist`
- <strong>肘部</strong> — `left_elbow` / `right_elbow`
- <strong>膝盖</strong> — `left_knee` / `right_knee`
- <strong>脚部</strong> — `left_foot` / `right_foot`

启用「<strong>双手</strong>」后，手机会完全控制每只已识别手的深度、旋转和手势。「<strong>左手</strong>」和「<strong>右手</strong>」显示各手柄的来源。丢失某只手后会松开该手的按键。连续多帧未识别到时，电脑摄像头可暂时控制该手柄的位置，直到手机重新识别该手。另一只手独立工作。

开启「<strong>仅用手机追踪双手</strong>」即可禁止手柄切换来源，同时保留电脑摄像头的身体追踪。如果手机看不到某只手，该手柄会在短暂延迟后停止追踪。电脑会记住此设置。

更新 Windows 驱动程序后重启 SteamVR。如果游戏支持全身追踪（FBT），请启用该功能，按提示校准虚拟形象，并在需要时分配上述追踪器标识。各游戏自行决定哪些部位会动。单个摄像头只能估算四肢的深度和方向。

### Android 上的 ARCore & OpenVINS

**[ARCore](https://developers.google.com/ar/devices)** · 使用手机摄像头，无需电脑摄像头或校准文件。 6DoF 追踪 → ARCore → 在此手机上测试追踪

**OpenVINS** · AuraVR 2K 使用 OpenVINS 融合后置摄像头、加速度计和陀螺仪的数据。在应用内扫描连接二维码即可通过 Wi-Fi 使用。6DoF 需要针对手机和采集设置进行有效的相机与 IMU 标定。请在手机装入头显后，单独测量并保存摄像头相对双眼的偏移。 [安装、标定与测试](../../docs/seguimiento-6dof.md)

Windows「<strong>SteamVR 与日志</strong>」中的「<strong>位置追踪 (6DoF)</strong>」可在使用过程中控制 ARCore / OpenVINS。在 Android 上，无论是否启用 6DoF，都可通过「<strong>打开 VR 视图</strong>」在应用内查看游戏。也可以使用 Chrome。

双摄像头立体采集仍在研究中，供未来版本参考。 [POCO X6 Pro 的 Camera2 报告](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## 构建

请使用 Windows x64、.NET 10 SDK 和 Zig。如果 `.buildtools` 中有 Zig，脚本会优先使用该副本。

```powershell
.\build.ps1
```

构建结果位于 `dist\AuraVR`。请在 Windows x64 上安装 <strong>.NET 10 Desktop</strong> 和 <strong>ASP.NET Core 10</strong> 运行时后再启动。

<a name="license"></a>

## 许可证

AuraVR 自有代码采用 [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`) 许可证。你可以使用、研究、修改和分享代码。分发构建版本时，请保留相关声明，并按 GPLv3 条款提供对应的源代码。

[第三方声明与 WebView2 附加许可](../../THIRD-PARTY-NOTICES.md) · [Android 构建说明](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · <strong>简体中文</strong> · [繁體中文](zh-Hant.md)

</div>
