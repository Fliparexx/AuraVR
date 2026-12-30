<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · <strong>日本語</strong> · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

<strong>PC でゲームを動かし、スマートフォンを VR ヘッドセットに。</strong>

<strong>ダウンロード · v0.4.9</strong> &nbsp; [更新内容](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [すべてのリリース](https://github.com/Fliparexx/AuraVR/releases)

[![Windows サーバー x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android アプリ ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[スクリーンショット](#screenshots) · [クイックスタート](#start) · [ハンドジェスチャー](#gestures) · [ウェブカメラと 6DoF](#tracking) · [ビルド](#build) · [ライセンス](#license)

</div>

AuraVR の QR コードを読み取り、スマートフォンを Cardboard ヘッドセットに取り付けて SteamVR でゲームを起動します。Windows から立体映像と音声を Wi-Fi で送信します。モニターやウィンドウを配信して仮想の大画面で遊ぶこともできます。

| 🎮 映像 | 🖐️ 手の操作 | 🧭 ヘッドトラッキング |
| --- | --- | --- |
| H.264、HEVC、AV1 から選び、最大 4K の解像度、ビットレート、鮮明さを調整します。 | 背面カメラで左右の手を個別のコントローラーとして認識します。親指と人差し指を合わせると発射、拳を握るとつかむ操作になります。 | 回転はスマートフォンのジャイロで検出します。位置の追跡には PC のウェブカメラか、カメラと IMU を正しく校正した OpenVINS を使います。 **[ARCore](https://developers.google.com/ar/devices)** · スマートフォンのカメラを使います。ウェブカメラや校正ファイルは不要です。 |

## 表示言語

サーバー、Android アプリ、ウェブビューアーは上記の 12 言語に対応しています。初回起動時はシステムの言語を使い、未対応の場合は英語で表示します。

- <strong>Windows</strong> — AuraVR 2K のタイトルの下で言語を選びます。ウェブカメラのパネルが開いている場合は開き直してください。
- <strong>Android</strong> — ホーム画面の 🌐 をタップします。内蔵ビューアーにも同じ言語が適用されます。
- <strong>ブラウザ</strong> — 起動画面で言語を選びます。選択はブラウザに保存されます。

翻訳はオフラインでも使えます。一部は機械翻訳です。[わかりにくい表現を報告する](https://github.com/Fliparexx/AuraVR/issues)際は、言語と画面名をお知らせください。

<a name="screenshots"></a>

## スクリーンショット

Windows ではサーバー起動前に解像度、FPS、鮮明さを設定できます。画像は配信開始前の映像パネルで、ネットワークアドレスは非表示にしています。

[![解像度、ビットレート、鮮明さ、音声の設定がある Windows サーバー](../../docs/imagenes/ja/servidor-windows.png)](../../docs/imagenes/ja/servidor-windows.png)

Android では「<strong>PC の QR コードをスキャン</strong>」をタップして Wi-Fi でペアリングします。この画面からビューアーを開いたり、6DoF をテストしたりできます。画像は Android エミュレーター上の AuraVR 0.4.9 です。

<p align="center">
  <a href="../../docs/imagenes/ja/conexion-android.png"><img src="../../docs/imagenes/ja/conexion-android.png" width="320" alt="Wi-Fi 接続、ビューアー、6DoF の操作ができる Android ホーム画面"></a>
</p>

<a name="start"></a>

## クイックスタート

1. Windows 用 ZIP をダウンロードして展開し、フォルダー内の `AuraVR.Server.exe` を実行します。ローカルビルドの場合は `dist\AuraVR` にあります。
2. SteamVR を閉じた状態で「<strong>映像とキャプチャ</strong>」から解像度を選びます。UHD なら <strong>3840 × 2160 (4K UHD)</strong> を選択します。初めて 4K を試すときは 30 FPS から始めてください。
3. 「<strong>SteamVR とログ</strong>」で「<strong>AuraVR ドライバーを有効化</strong>」、続いて「<strong>サーバーと SteamVR を起動</strong>」をクリックします。SteamVR のルームセットアップでは立位のみを選びます。着席してプレイできます。
4. アプリの場合は Windows で「<strong>Android 用 QR コード</strong>」を選び、スマートフォンで「<strong>PC の QR コードをスキャン</strong>」「<strong>VR を開始</strong>」の順にタップし、横向きでヘッドセットに装着します。ブラウザの場合は Windows で「<strong>ブラウザ用 QR コード</strong>」を選びます。
5. Steam からゲームを起動します。スマートフォンの画面をタップすると受信解像度、コーデック、FPS がわかります。「<strong>以前のドライバーに戻す</strong>」で以前のヘッドセットに戻せます。

## スマートフォンの接続

サーバーの動作中はローカルネットワークから配信にアクセスできます。信頼できるネットワークで使ってください。

- <strong>アプリ用 QR コード</strong> — アプリは PC の証明書のフィンガープリントを確認します。サーバーを再起動するたびに最新のコードを読み取ってください。一致しない場合は、選択したアドレスがスマートフォンと同じネットワークにあることを確認してから再接続します。コードやリンクを他人と共有しないでください。
- <strong>Wi-Fi または USB テザリング</strong> — AuraVR で使用するネットワークを選び、QR コードの HTTPS リンクを開きます。ジャイロと WebCodecs にはブラウザのセキュアコンテキストが必要です。サーバーはローカル証明書を使います。安全でないと表示される場合は Android の ADB トンネルを試してください。
- <strong>Android の USB ADB</strong> — [Platform-Tools](https://developer.android.com/tools/releases/platform-tools) をインストールしてスマートフォンを接続し、USB デバッグを有効にして許可します。「<strong>USB (ADB)</strong>」をクリックし、スマートフォンで `http://localhost:8080` を開きます。端末自身の `localhost` を経由するため、LAN の HTTPS 証明書を使いません。

### Windows で QR 接続をテストする

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` は AuraVR の HTTPS サーバーと Windows の非公開チャネルを使って、証明書、API アクセス、WebSocket 通信を確認します。誤ったフィンガープリントや無効なセッションキーが拒否されることも確認します。

PC の TCP 接続も確認するには、サーバーを終了し、ネイティブコンポーネントをビルドしてプロジェクトのルートで次のコマンドを実行します。

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

ネットワークテストだけが失敗した場合は、スマートフォンで最新の QR コードを試してください。中継機器が HTTPS 証明書を再署名するとフィンガープリントが変わるため、AuraVR はその接続を拒否します。必ず実機でも確認してください。

## ゲーム設定

- <strong>SteamVR 直接出力</strong> — ドライバーはコンポジターの立体映像を送ります。<strong>3840 × 2160</strong> は両目の合計で、片目は <strong>1920 × 2160</strong> です。解像度、リフレッシュレート、視野角、描画倍率を変えたら AuraVR から SteamVR を再起動します。
- <strong>通常のゲーム</strong> — モニターまたはウィンドウを選びます。両目に同じ画像を表示する、左右にずらして奥行きを表現する、元の左右並列映像（SBS）を維持する方法があります。出力解像度に合わせて拡大縮小します。ウィンドウの取り込みにはウィンドウモードかボーダーレスが適しています。
- <strong>映像コーデック</strong> — ビルド 0.4.8 では H.264 と JPEG に HEVC（H.265）と AV1 が加わります。サーバーと APK を更新するか、更新済みサーバーのウェブビューアーを HTTPS で開いてください。
- <strong>互換性</strong> — まず H.264 を使い、両端末が対応していれば HEVC を試します。AV1 で遊ぶ前に FPS とエンコード時間を比較してください。PC には Windows Media Foundation のエンコーダー、ビューアーには対応する WebCodecs デコーダーが必要です。全端末が同じ映像を受信します。処理に失敗した場合や非対応端末がある場合、H.264、JPEG の順で試します。使用中のコーデックはサーバーとビューアーの統計に表示されます。
- <strong>画質</strong> — H.264、HEVC、AV1 の目標値は 10～250 Mbps です。空や暗い場面で「<strong>ヘッドセット設定 → グラデーションを滑らかにする</strong>」を試してください。JPEG でも有効で、圧縮は「<strong>JPEG 画質 (%)</strong>」で別途調整できます。
- <strong>Shinecon SC-G06</strong> — PC で「<strong>レンズとトラッキング → ヘッドセット設定 → Shinecon SC-G06</strong>」を選びます。メーカーの光学設定用 QR コードに基づいたプロファイルです。スマートフォンの「<strong>ヘッドセット設定</strong>」に画面の実際の対角寸法を入力します。初期値の 6.67 インチは POCO X6 Pro 用です。 [Shinecon プロファイル](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- <strong>光学設定</strong> — PC でレンズプロファイル、瞳孔間距離、倍率、色収差を調整します。スマートフォンでは追跡方式の変更、レンズ補正の無効化、画像の回転ができます。
- <strong>鮮明さ</strong> — Windows の「<strong>映像とキャプチャ</strong>」で「<strong>シャープネス</strong>」を設定します。スマートフォンでは画像をタップし、「<strong>シャープネス</strong>」で独自の値を指定するか「<strong>PC の設定を使用</strong>」を選びます。パネルには描画ピクセル数が表示されます。<strong>2712 × 1220 (POCO X6 Pro)</strong> はその機種の画面に合わせた設定です。
- <strong>操作</strong> — ダブルタップか `Ctrl + Alt + R` で中心を合わせます。通常のゲームでは `Ctrl + Alt + M` でジャイロマウスを切り替えます。SteamVR では AuraVR 2K を接続すると Android のカメラと IMU で位置を追跡できます。
- <strong>音声</strong> — PC 音声を有効にすると Windows の既定の出力が配信されます。「<strong>VR を開始</strong>」で再生を開始します。

<a name="gestures"></a>

## SteamVR で手をコントローラーとして使う

1. PC の「<strong>SteamVR とログ</strong>」で「<strong>カメラによるコントローラー操作を許可</strong>」にチェックを入れ、AuraVR から SteamVR を起動します。
2. 接続した端末の画面をタップして「<strong>手</strong>」を選び、背面カメラを有効にしてアクセスを許可します。信頼できる HTTPS リンクか USB ADB トンネルを使います。
3. カメラをふさがず、明るい場所で両手を画角内に収めます。左右が逆の場合はスマートフォンで「<strong>左右の手を入れ替える</strong>」を選びます。
4. 「<strong>カメラによるコントローラー操作</strong>」を開くと、認識中の手と、指を曲げたり伸ばしたりしたときのボタン入力を確認できます。
5. 「<strong>自動（利用可能なら広角）</strong>」は標準の背面カメラで開始します。ブラウザが超広角レンズを識別できるか、1× 未満の光学ズームを使える場合は超広角に切り替えます。使用中のレンズは画面に表示されます。「<strong>標準の背面カメラのみ</strong>」や番号指定も選べます。POCO X6 Pro の広角の初期対角視野角は 120° です。 [端末仕様](https://www.mi.com/global/product/poco-x6-pro/specs/)

| ジェスチャー | SteamVR の入力 |
| --- | --- |
| 親指と人差し指を合わせる | トリガー |
| 拳を握る。従来のグリップ設定では指を 3 本曲げても可 | グリップ |
| 親指と中指を合わせる | X / A |
| 親指と薬指を合わせる | Y / B |
| 親指と小指を合わせたまま手を動かす | スティック |
| 親指と小指を合わせたまま人差し指を曲げる | スティック押し込み |
| 左手の人差し指と中指で V 字を 0.5 秒保つ | ゲームメニュー |
| 右手の人差し指と中指で V 字を 0.5 秒保つ | システム（SteamVR ダッシュボード） |
| 親指を人差し指の付け根に置く | 親指レストのタッチ |

左右は独立して動作し、見失った手のボタンだけが解除されます。AuraVR 2K では Android カメラのフレームと撮影時点の 6DoF 位置・姿勢を利用できます。手の奥行きは推定値です。自動割り当てがない場合は SteamVR の設定で AuraVR コントローラーの操作を割り当ててください。

<a name="tracking"></a>

## 頭部の 6DoF トラッキング

### PC のウェブカメラとスマートフォンのジャイロ（試験機能）

1. Windows で「<strong>SteamVR 直接出力 → SteamVR とログ → PC カメラで全身を追跡</strong>」を選びます。パネルは Microsoft Edge WebView2 とローカルの MediaPipe Pose モデルを使います。サーバーの起動前にもテストできます。
2. 「<strong>カメラを起動</strong>」をクリックしてアクセスを許可します。ノート PC は水平に固定し、しゃがんでも肩と腰が映るようにします。画面内には 1 人だけ入ってください。
3. カメラから胴体までの最初の水平距離と、同じ側の肩から腰までの長さを cm で入力します。初期値は例です。Android で ARCore / OpenVINS が動いていれば停止します。「<strong>5秒後に中央を設定し SteamVR で使用</strong>」を押し、ノート PC に向かって XYZ が出るまで静止します。
4. 各軸に沿って決まった距離を移動します。右に動くと X が増え、しゃがむと Y が減り、カメラに近づくと Z が減ります。その場でゆっくり回り、背中を向けた場合も試します。値が大きく変わったり追跡が切れたりしたら、画角、照明、寸法を確認します。
5. パネルを開いたままヘッドセットを接続し、ノート PC に向かってダブルタップか `Ctrl + Alt + R` で中心を合わせます。ARCore / OpenVINS に戻すときは「<strong>停止</strong>」を押し Android で追跡を再開します。校正ファイルはウェブカメラとは別です。

スマートフォンが回転を測り、ウェブカメラが両肩の中点と胴体の見かけの大きさから移動を推定します。横を向いたり傾いたり腰が隠れたりすると、奥行きがずれるか追跡が途切れます。胴体を見失うと最後の位置を保持し、ジャイロは動作し続けます。パネルに状態が表示され、復帰時は徐々に動きが戻ります。画像は PC 内で処理されます。

#### SteamVR で腕と脚を追跡する

「<strong>SteamVR で腕と脚を追跡</strong>」を有効にし、足先と上げた手が映るまで下がります。プレビューでは左が緑、右が紫です。装着前に腕と脚を 1 本ずつ確認します。

PC はカメラ、2 つの測定値、腕と脚の設定を記憶します。場所が変わったら距離を確認し、毎回開始時に中心を合わせます。

接続中は 7 個のボディートラッカーが SteamVR に送られます。

- <strong>腰</strong> — `AURAVR-waist`
- <strong>肘</strong> — `left_elbow` / `right_elbow`
- <strong>膝</strong> — `left_knee` / `right_knee`
- <strong>足</strong> — `left_foot` / `right_foot`

「<strong>手</strong>」が有効な場合、検出した手の奥行き、回転、ジェスチャーはすべてスマートフォンが制御します。「<strong>左手</strong>」「<strong>右手</strong>」に入力元が表示されます。手を見失うとその手のボタンが解除され、数フレーム後にウェブカメラが動きを代行できます。再検出するとスマートフォンに戻ります。反対の手には影響しません。

「<strong>手はスマートフォンのみで追跡</strong>」を有効にすると、体の追跡を残して手の切り替えだけを停止できます。手を見失うと少し後にそのコントローラーの追跡が止まります。設定は PC に保存されます。

Windows ドライバーの更新後は SteamVR を再起動してください。全身追跡（FBT）対応ゲームでは機能を有効にし、指示に従ってアバターを校正し、必要なら上記 ID を割り当てます。動く部位はゲーム次第です。単眼カメラによる手足の奥行きと向きは推定値です。

### Android の ARCore & OpenVINS

**[ARCore](https://developers.google.com/ar/devices)** · スマートフォンのカメラを使います。ウェブカメラや校正ファイルは不要です。 6DoF トラッキング → ARCore → このスマートフォンでトラッキングをテスト

**OpenVINS** · AuraVR 2K は OpenVINS で背面カメラ、加速度センサー、ジャイロのデータを統合します。アプリで接続用 QR コードを読み取ると Wi-Fi で使えます。6DoF には端末と撮影設定に合ったカメラと IMU の校正が必要です。カメラと目の位置のずれは装着状態で別途測定して保存します。 [導入、校正、テスト](../../docs/seguimiento-6dof.md)

Windows の「<strong>SteamVR とログ</strong>」にある「<strong>位置トラッキング（6DoF）</strong>」でセッション中の ARCore / OpenVINS を制御します。Android の「<strong>VR ビューを開く</strong>」で 6DoF の有無にかかわらずアプリ内にゲームが表示されます。Chrome も使えます。

カメラ 2 台でのステレオ撮影は将来の機能として検討中です。 [POCO X6 Pro の Camera2 調査](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## ビルド

Windows x64 に .NET 10 SDK と Zig を用意します。`.buildtools` に Zig があればスクリプトはそのコピーを使います。

```powershell
.\build.ps1
```

出力先は `dist\AuraVR` です。実行には Windows x64 用の <strong>.NET 10 Desktop</strong> と <strong>ASP.NET Core 10</strong> のランタイムが必要です。

<a name="license"></a>

## ライセンス

AuraVR 独自のコードには [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`) が適用されます。使用、調査、改変、共有が可能です。ビルドを配布する際は、表示義務のある告知を残し、GPLv3 の条件に従って対応するソースコードを提供してください。

[第三者の権利表示と WebView2 の追加許可](../../THIRD-PARTY-NOTICES.md) · [Android のビルド手順](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · <strong>日本語</strong> · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
