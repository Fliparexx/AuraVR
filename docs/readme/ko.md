<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · <strong>한국어</strong> · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

<strong>게임은 PC에서 실행하고 스마트폰은 VR 헤드셋으로 사용하세요.</strong>

<strong>다운로드 · v0.4.9</strong> &nbsp; [변경 사항](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [전체 버전](https://github.com/Fliparexx/AuraVR/releases)

[![Windows 서버 x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Android 앱 ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[스크린샷](#screenshots) · [빠른 시작](#start) · [손동작](#gestures) · [웹캠과 6DoF](#tracking) · [빌드](#build) · [라이선스](#license)

</div>

AuraVR QR 코드를 스캔하고 스마트폰을 Cardboard 헤드셋에 끼운 뒤 SteamVR 게임을 실행하세요. Windows에서 Wi-Fi로 입체 영상과 소리를 보냅니다. 모니터나 창 하나를 전송해 가상 대형 화면에서 게임을 즐길 수도 있습니다.

| 🎮 영상 | 🖐️ 손 | 🧭 머리 추적 |
| --- | --- | --- |
| H.264, HEVC, AV1 중에서 선택하고 최대 4K 해상도, 비트 전송률, 선명도를 조정하세요. | 후면 카메라가 양손을 각각 독립된 컨트롤러로 추적합니다. 엄지와 검지를 맞대면 발사하고 주먹을 쥐면 물건을 잡습니다. | 회전은 스마트폰 자이로스코프가 측정합니다. 위치 추적에는 PC 웹캠이나 카메라와 IMU를 정확히 보정한 OpenVINS를 사용하세요. **[ARCore](https://developers.google.com/ar/devices)** · 웹캠이나 보정 파일 없이 휴대전화 카메라를 사용합니다. |

## 화면 언어

서버, Android 앱, 웹 뷰어는 위의 12개 언어를 지원합니다. 처음 실행할 때 시스템 언어를 사용하며, 지원하지 않는 언어라면 영어로 표시합니다.

- <strong>Windows</strong> — AuraVR 2K 제목 아래에서 언어를 선택하세요. 웹캠 패널이 열려 있었다면 닫았다가 다시 여세요.
- <strong>Android</strong> — 홈 화면에서 🌐 아이콘을 누르세요. 내장 뷰어는 앱의 언어를 따릅니다.
- <strong>브라우저</strong> — 시작 화면에서 언어를 선택하세요. 브라우저가 선택을 기억합니다.

번역은 오프라인에서도 작동합니다. 일부 문구는 자동 번역되었습니다. [어색한 문구를 신고할 때](https://github.com/Fliparexx/AuraVR/issues) 언어와 화면 이름을 알려 주세요.

<a name="screenshots"></a>

## 스크린샷

Windows에서 서버를 시작하기 전에 해상도, FPS, 선명도를 설정합니다. 아래 화면은 전송 대기 상태이며 네트워크 주소는 가렸습니다.

[![해상도, 비트 전송률, 선명도, 오디오 설정이 있는 Windows 서버](../../docs/imagenes/ko/servidor-windows.png)](../../docs/imagenes/ko/servidor-windows.png)

Android에서 <strong>PC의 QR 코드 스캔</strong> 버튼을 눌러 Wi-Fi로 연결하세요. 여기서 뷰어를 열거나 6DoF 추적을 테스트할 수도 있습니다. Android 에뮬레이터에서 실행한 AuraVR 0.4.9 화면입니다.

<p align="center">
  <a href="../../docs/imagenes/ko/conexion-android.png"><img src="../../docs/imagenes/ko/conexion-android.png" width="320" alt="Wi-Fi 연결, 뷰어 및 6DoF 제어 기능이 있는 Android 홈 화면"></a>
</p>

<a name="start"></a>

## 빠른 시작

1. Windows ZIP 파일을 내려받아 압축을 풀고 폴더에서 `AuraVR.Server.exe` 파일을 실행하세요. 직접 빌드한 경우 `dist\AuraVR` 폴더에 있습니다.
2. SteamVR을 닫고 <strong>영상 및 캡처</strong> 메뉴에서 해상도를 정하세요. UHD는 <strong>3840 × 2160 (4K UHD)</strong>를 선택합니다. 처음 4K를 시험할 때는 30 FPS로 시작하세요.
3. <strong>SteamVR 및 로그</strong> 메뉴에서 <strong>AuraVR 드라이버 활성화</strong> 버튼을 누른 뒤 <strong>서버 및 SteamVR 시작</strong> 버튼을 누르세요. SteamVR에서 공간 설정을 요청하면 서 있는 자세 전용 모드를 선택하세요. 앉아서 플레이해도 됩니다.
4. 앱을 쓰려면 Windows에서 <strong>Android용 QR 코드</strong> 항목을 선택하세요. 스마트폰에서 <strong>PC의 QR 코드 스캔</strong>, <strong>VR 시작</strong> 순으로 누르고 헤드셋에 가로로 끼우세요. 브라우저를 쓰려면 Windows에서 <strong>브라우저용 QR 코드</strong> 항목을 선택하세요.
5. Steam에서 게임을 실행하세요. 스마트폰 화면을 누르면 수신 해상도, 코덱과 FPS를 볼 수 있습니다. 이전 헤드셋으로 돌아가려면 <strong>이전 드라이버 복원</strong> 버튼을 누르세요.

## 스마트폰 연결

서버가 실행되는 동안 로컬 네트워크에서 스트림에 접근할 수 있습니다. 신뢰하는 네트워크에서 사용하세요.

- <strong>앱용 QR 코드</strong> — 앱이 PC 인증서의 지문을 확인합니다. 서버를 다시 시작할 때마다 새 코드를 스캔하세요. 지문이 다르면 선택한 주소가 스마트폰의 네트워크에 속하는지 확인한 뒤 다시 연결하세요. QR 코드와 링크를 공유하지 마세요.
- <strong>Wi-Fi 또는 USB 테더링</strong> — AuraVR에서 해당 네트워크 인터페이스를 선택하고 QR 코드의 HTTPS 링크를 여세요. 자이로스코프와 WebCodecs에는 브라우저의 보안 컨텍스트가 필요합니다. 서버는 로컬 인증서를 사용합니다. 브라우저가 계속 안전하지 않다고 표시하면 Android ADB 터널을 사용해 보세요.
- <strong>Android USB ADB</strong> — [Platform-Tools](https://developer.android.com/tools/releases/platform-tools) 를 설치하고 스마트폰을 연결하세요. USB 디버깅을 켜고 승인한 뒤 <strong>USB (ADB)</strong> 버튼을 누르세요. 스마트폰에서 `http://localhost:8080` 을 여세요. 터널이 스마트폰 자체의 `localhost` 를 사용하므로 로컬 네트워크 HTTPS 인증서가 필요 없습니다.

### Windows에서 QR 연결 테스트

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` 테스트는 AuraVR HTTPS 서버와 Windows 전용 채널로 인증서, API 접근 및 WebSocket 메시지 교환을 확인합니다. 잘못된 지문과 유효하지 않은 세션 키가 거부되는지도 검사합니다.

PC의 TCP 연결도 확인하려면 서버를 닫고 네이티브 구성 요소를 빌드한 뒤 프로젝트 루트에서 다음 명령을 실행하세요.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

네트워크 테스트만 실패하면 스마트폰에서 현재 QR 코드를 확인하세요. 중간 장치가 HTTPS 인증서에 다시 서명하면 지문이 바뀌므로 AuraVR은 연결을 거부해야 합니다. 실제 스마트폰에서도 연결을 확인하세요.

## 게임 설정

- <strong>SteamVR 직접 출력</strong> — 드라이버가 컴포지터의 입체 프레임을 전달합니다. <strong>3840 × 2160</strong> 는 양쪽 눈을 합친 해상도이며 한쪽 눈은 <strong>1920 × 2160</strong> 입니다. 해상도, 주사율, 시야각 또는 렌더링 배율을 바꾸면 AuraVR에서 SteamVR을 다시 시작하세요.
- <strong>일반 게임</strong> — 모니터나 창을 선택하세요. 양쪽 눈에 같은 영상을 복제하거나 수평으로 어긋나게 배치해 깊이를 표현하거나 좌우 분할(SBS) 원본을 유지할 수 있습니다. 출력 해상도에 맞춰 크기가 조절됩니다. 창 캡처에는 창 모드나 테두리 없는 모드가 적합합니다.
- <strong>영상 코덱</strong> — 빌드 0.4.8부터 H.264와 JPEG에 HEVC(H.265)와 AV1이 추가됩니다. 서버와 APK를 모두 업데이트하거나 새 서버의 웹 뷰어를 HTTPS로 여세요.
- <strong>호환성</strong> — H.264부터 시작하고 두 장치가 지원하면 HEVC를 시험하세요. AV1으로 게임을 하기 전에 FPS와 인코딩 시간을 비교하세요. PC에는 Windows Media Foundation 인코더가, 뷰어에는 호환되는 WebCodecs 디코더가 필요합니다. 모든 뷰어가 같은 스트림을 공유합니다. 오류가 나거나 지원하지 않는 뷰어가 있으면 H.264, JPEG 순으로 시도합니다. 서버 패널과 뷰어 통계에서 실제 코덱을 확인할 수 있습니다.
- <strong>화질</strong> — H.264, HEVC, AV1은 목표 비트 전송률을 10~250 Mbps로 지정할 수 있습니다. 하늘이나 어두운 장면에서 <strong>헤드셋 설정 → 색상 그라데이션 부드럽게</strong> 옵션을 시험하세요. JPEG에도 적용되며 <strong>JPEG 품질 (%)</strong> 슬라이더로 압축 품질을 따로 정합니다.
- <strong>Shinecon SC-G06</strong> — PC에서 <strong>렌즈 및 추적 → 헤드셋 프로필 → Shinecon SC-G06</strong> 항목을 선택하세요. 제조사의 광학 QR 코드를 사용한 프로필입니다. 스마트폰에서 <strong>헤드셋 설정</strong> 메뉴에 실제 화면 대각선 길이를 입력하세요. 기본값 6.67인치는 POCO X6 Pro 기준입니다. [Shinecon 프로필](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- <strong>광학 설정</strong> — PC에서 렌즈 프로필, 동공 간 거리, 배율과 색수차를 조절하세요. 스마트폰에서 추적 방식을 바꾸거나 렌즈 보정을 끄거나 화면을 회전할 수 있습니다.
- <strong>선명도</strong> — Windows의 <strong>영상 및 캡처</strong> 메뉴에서 <strong>선명도</strong> 값을 조정하세요. 스마트폰에서 영상을 누르고 <strong>선명도</strong> 메뉴에서 별도 값을 설정하거나 <strong>PC 설정 사용</strong> 항목을 선택하세요. 패널에는 실제 렌더링 픽셀 크기가 표시됩니다. <strong>2712 × 1220 (POCO X6 Pro)</strong> 프리셋은 해당 기기의 화면과 일치합니다.
- <strong>조작</strong> — 두 번 탭하거나 `Ctrl + Alt + R` 키를 눌러 중심을 맞추세요. 일반 게임에서 `Ctrl + Alt + M` 키로 자이로 마우스를 켜거나 끕니다. SteamVR에서는 AuraVR 2K를 연결해 Android 카메라와 IMU로 위치를 추적할 수 있습니다.
- <strong>오디오</strong> — PC 오디오를 켜면 Windows 기본 출력이 전송됩니다. <strong>VR 시작</strong> 버튼을 누르면 재생이 시작됩니다.

<a name="gestures"></a>

## SteamVR에서 카메라로 손을 컨트롤러처럼 사용하기

1. PC의 <strong>SteamVR 및 로그</strong> 메뉴에서 <strong>카메라 컨트롤러 허용</strong> 옵션을 켜고 AuraVR에서 SteamVR을 실행하세요.
2. 연결된 뷰어의 화면을 누르고 <strong>손</strong> 항목을 선택하세요. 후면 카메라를 켜고 접근을 허용하세요. 신뢰할 수 있는 HTTPS 링크나 USB ADB 터널을 사용하세요.
3. 카메라를 가리지 말고 밝은 곳에서 손이 화면에 들어오게 하세요. 좌우가 반대이면 스마트폰에서 <strong>왼손과 오른손 바꾸기</strong> 옵션을 선택하세요.
4. 스마트폰에서 <strong>카메라 컨트롤러</strong> 메뉴를 열면 어떤 손을 인식하고 손가락을 굽히거나 펼 때 어떤 버튼이 작동하는지 확인할 수 있습니다.
5. <strong>자동 (가능한 경우 광각)</strong> 설정은 일반 후면 카메라로 시작합니다. 브라우저가 초광각 렌즈를 인식하거나 1× 미만의 광학 줌을 허용하면 초광각을 사용합니다. 뷰어에 실제 렌즈가 표시됩니다. <strong>기본 후면 카메라만</strong> 또는 렌즈 번호를 직접 고를 수도 있습니다. POCO X6 Pro의 광각 기본 대각선 시야각은 120°입니다. [기기 사양](https://www.mi.com/global/product/poco-x6-pro/specs/)

| 손동작 | SteamVR 입력 |
| --- | --- |
| 엄지와 검지를 맞대기 | 트리거 |
| 주먹을 쥐거나 클래식 그립 사용 시 손가락 세 개 굽히기 | 그립 |
| 엄지와 중지를 맞대기 | X / A |
| 엄지와 약지를 맞대기 | Y / B |
| 엄지와 새끼손가락을 맞댄 채 손 움직이기 | 조이스틱 |
| 엄지와 새끼손가락을 맞댄 채 검지 굽히기 | 조이스틱 클릭 |
| 왼손 검지와 중지로 V자를 0.5초 유지 | 게임 메뉴 |
| 오른손 검지와 중지로 V자를 0.5초 유지 | 시스템(SteamVR 대시보드) |
| 엄지를 검지 뿌리에 올리기 | 엄지 받침 터치 |

컨트롤러는 독립적으로 작동합니다. 한 손을 놓치면 그 손의 버튼만 해제됩니다. AuraVR 2K를 사용하면 Android 카메라 프레임과 촬영 시점의 6DoF 위치 및 방향을 함께 사용할 수 있습니다. 손의 깊이는 추정값입니다. 게임에서 버튼을 자동으로 지정하지 않으면 SteamVR 설정에서 AuraVR 컨트롤러 동작을 지정하세요.

<a name="tracking"></a>

## 6DoF 머리 추적

### PC 웹캠과 스마트폰 자이로스코프(실험 기능)

1. Windows에서 <strong>SteamVR 직접 출력 → SteamVR 및 로그 → PC 웹캠으로 신체 추적</strong> 항목을 선택하세요. 패널은 Microsoft Edge WebView2와 로컬 MediaPipe Pose 모델을 사용합니다. 서버 시작 전에도 테스트할 수 있습니다.
2. <strong>카메라 켜기</strong> 버튼을 누르고 접근을 허용하세요. 노트북을 수평으로 고정하고 웅크려도 어깨와 골반이 보이게 하세요. 화면에는 한 사람만 나와야 합니다.
3. 카메라와 몸통 사이의 초기 수평 거리와 같은 쪽 어깨에서 골반까지의 길이를 cm 단위로 입력하세요. 기본값은 예시입니다. Android에서 ARCore / OpenVINS가 작동 중이면 중지하세요. <strong>5초 후 중앙 정렬 및 SteamVR에서 사용</strong> 버튼을 누르고 노트북을 바라본 채 XYZ가 나타날 때까지 움직이지 마세요.
4. 각 축을 따라 정해진 거리를 움직여 보세요. 오른쪽으로 가면 X가 커지고, 웅크리면 Y가 작아지고, 카메라에 가까워지면 Z가 작아집니다. 제자리에서 등을 보일 때까지 천천히 돌아보세요. 값이 튀거나 추적이 끊기면 구도, 조명과 입력한 치수를 확인하세요.
5. 패널을 열어 두고 헤드셋을 연결한 뒤 노트북을 보며 두 번 탭하거나 `Ctrl + Alt + R` 키로 중심을 맞추세요. ARCore / OpenVINS로 돌아가려면 <strong>중지</strong> 버튼을 누르고 Android에서 추적을 다시 시작하세요. 보정 파일은 웹캠과 별개입니다.

스마트폰은 회전을 측정하고 웹캠은 양쪽 어깨의 중점과 화면에 보이는 몸통 크기로 움직임을 추정합니다. 옆으로 돌거나 기울거나 골반이 가려지면 깊이가 달라지거나 추적이 끊길 수 있습니다. 몸통을 놓치면 마지막 위치를 유지하고 자이로는 계속 작동합니다. 패널이 상태를 알리고 추적은 점진적으로 복구됩니다. 영상은 PC에서 처리됩니다.

#### SteamVR에서 팔과 다리 추적

<strong>SteamVR에서 팔과 다리 추적</strong> 옵션을 켜 두세요. 발과 들어 올린 손이 모두 보일 때까지 뒤로 물러나세요. 미리보기에서 왼쪽은 녹색, 오른쪽은 보라색입니다. 헤드셋을 쓰기 전에 팔과 다리를 하나씩 확인하세요.

PC는 카메라, 두 가지 측정값과 팔다리 설정을 기억합니다. 자리를 옮기면 거리를 확인하고 매번 시작할 때 중심을 다시 맞추세요.

헤드셋이 연결되면 AuraVR이 신체 트래커 7개를 제공합니다.

- <strong>허리</strong> — `AURAVR-waist`
- <strong>팔꿈치</strong> — `left_elbow` / `right_elbow`
- <strong>무릎</strong> — `left_knee` / `right_knee`
- <strong>발</strong> — `left_foot` / `right_foot`

<strong>손</strong> 기능을 켜면 스마트폰이 인식한 손의 깊이, 회전, 제스처를 전부 제어합니다. <strong>왼손</strong> 및 <strong>오른손</strong> 항목에 각 입력 출처가 표시됩니다. 손을 놓치면 해당 버튼이 해제됩니다. 여러 프레임 동안 보이지 않으면 스마트폰이 다시 인식할 때까지 웹캠이 그 컨트롤러를 움직일 수 있습니다. 반대쪽은 독립적으로 작동합니다.

<strong>휴대폰으로만 손 추적</strong> 옵션을 켜면 웹캠의 신체 추적을 유지하면서 손 전환만 끌 수 있습니다. 스마트폰이 손을 놓치면 잠시 후 해당 컨트롤러의 추적이 멈춥니다. PC가 이 설정을 저장합니다.

Windows 드라이버 업데이트 후 SteamVR을 다시 시작하세요. 전신 추적(FBT)을 지원하는 게임에서는 해당 기능을 켜고 안내에 따라 아바타를 보정한 뒤 필요하면 위 ID를 지정하세요. 움직이는 신체 부위는 게임마다 다릅니다. 카메라 한 대로는 팔다리의 깊이와 방향을 추정합니다.

### Android용 ARCore & OpenVINS

**[ARCore](https://developers.google.com/ar/devices)** · 웹캠이나 보정 파일 없이 휴대전화 카메라를 사용합니다. 6DoF 추적 → ARCore → 이 휴대폰에서 추적 테스트

**OpenVINS** · AuraVR 2K는 OpenVINS로 후면 카메라, 가속도계, 자이로스코프 데이터를 결합합니다. 앱에서 연결용 QR 코드를 스캔해 Wi-Fi로 플레이하세요. 6DoF에는 기기와 촬영 설정에 맞는 카메라–IMU 보정이 필요합니다. 카메라와 눈 사이의 위치 차이는 스마트폰을 헤드셋에 넣은 상태에서 별도로 측정하고 저장하세요. [설치, 보정 및 테스트](../../docs/seguimiento-6dof.md)

Windows의 <strong>SteamVR 및 로그</strong> 메뉴에서 <strong>위치 추적 (6DoF)</strong> 옵션으로 세션 중 ARCore / OpenVINS를 제어합니다. Android에서 <strong>VR 화면 열기</strong> 버튼을 누르면 6DoF 사용 여부와 관계없이 앱 안에서 게임을 볼 수 있습니다. Chrome도 사용 가능합니다.

카메라 두 대를 이용한 입체 촬영은 향후 버전을 위해 검토 중입니다. [POCO X6 Pro Camera2 보고서](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## 빌드

Windows x64에 .NET 10 SDK와 Zig를 준비하세요. `.buildtools` 폴더에 Zig가 있으면 스크립트가 해당 파일을 사용합니다.

```powershell
.\build.ps1
```

빌드 결과는 `dist\AuraVR` 폴더에 저장됩니다. 실행하려면 Windows x64용 <strong>.NET 10 Desktop</strong> 및 <strong>ASP.NET Core 10</strong> 런타임을 설치하세요.

<a name="license"></a>

## 라이선스

AuraVR 자체 코드는 [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`) 라이선스로 배포됩니다. 코드를 사용, 연구, 수정 및 공유할 수 있습니다. 빌드를 배포할 때는 고지문을 유지하고 GPLv3 조건에 따라 해당 소스 코드를 제공하세요.

[타사 고지 및 WebView2 추가 허용 사항](../../THIRD-PARTY-NOTICES.md) · [Android 빌드 방법](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · <strong>한국어</strong> · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
