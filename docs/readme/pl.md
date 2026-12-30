<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
**Polski** · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Komputer uruchamia grę. Telefon staje się goglami VR.**

**Pobierz · v0.4.9** &nbsp; [Co nowego](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Wszystkie wersje](https://github.com/Fliparexx/AuraVR/releases)

[![Serwer Windows x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Aplikacja na Androida ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Zrzuty ekranu](#screenshots) · [Szybki start](#start) · [Gesty dłoni](#gestures) · [Kamera i 6DoF](#tracking) · [Kompilacja](#build) · [Licencja](#license)

</div>

Zeskanuj kod QR AuraVR, włóż telefon do gogli Cardboard i uruchom grę w SteamVR. Windows przesyła obraz stereoskopowy i dźwięk przez Wi-Fi. Możesz też przesyłać obraz monitora lub okna i grać na dużym wirtualnym ekranie.

| 🎮 Obraz | 🖐️ Dłonie | 🧭 Śledzenie głowy |
| --- | --- | --- |
| Wybierz H.264, HEVC lub AV1. Ustaw rozdzielczość do 4K, przepływność i ostrość. | Tylna kamera śledzi każdą dłoń jako osobny kontroler. Złącz kciuk z palcem wskazującym, aby strzelić, lub zaciśnij pięść, aby chwycić. | Żyroskop telefonu mierzy obrót. Do śledzenia pozycji użyj kamery komputera lub OpenVINS z poprawną kalibracją kamery i IMU. **[ARCore](https://developers.google.com/ar/devices)** · Korzystaj z aparatu telefonu bez kamery internetowej i plików kalibracji. |

## Języki interfejsu

Serwer, aplikacja na Androida i widok w przeglądarce obsługują 12 języków wymienionych powyżej. Przy pierwszym uruchomieniu wybierają język systemu, a jeśli jest niedostępny, angielski.

- **Windows** — Wybierz język pod tytułem AuraVR 2K. Jeśli panel kamery był otwarty, zamknij go i otwórz ponownie.
- **Android** — Dotknij 🌐 na ekranie głównym. Wbudowany widok VR używa języka aplikacji.
- **Przeglądarka** — Wybierz język na ekranie startowym. Przeglądarka zapamięta wybór.

Tłumaczenia działają offline. Część powstała automatycznie. [Zgłaszając niejasny tekst](https://github.com/Fliparexx/AuraVR/issues), podaj język i nazwę ekranu.

<a name="screenshots"></a>

## Zrzuty ekranu

W Windows wybierz rozdzielczość, liczbę klatek i ostrość przed uruchomieniem serwera. Panel pokazano przed rozpoczęciem transmisji, z ukrytym adresem sieciowym.

[![Serwer Windows z ustawieniami rozdzielczości, przepływności, ostrości i dźwięku](../../docs/imagenes/pl/servidor-windows.png)](../../docs/imagenes/pl/servidor-windows.png)

Na Androidzie dotknij **Zeskanuj kod QR z komputera**, aby sparować urządzenia przez Wi-Fi. Tu możesz też otworzyć widok VR lub sprawdzić śledzenie 6DoF. Zrzut z AuraVR 0.4.9 w emulatorze Androida.

<p align="center">
  <a href="../../docs/imagenes/pl/conexion-android.png"><img src="../../docs/imagenes/pl/conexion-android.png" width="320" alt="Ekran główny Androida z parowaniem Wi-Fi, widokiem VR i opcjami 6DoF"></a>
</p>

<a name="start"></a>

## Szybki start

1. Pobierz i rozpakuj ZIP dla Windows. Uruchom `AuraVR.Server.exe` z rozpakowanego folderu. Po lokalnej kompilacji plik znajdziesz w `dist\AuraVR`.
2. Zamknij SteamVR i ustaw rozdzielczość w **Obraz i przechwytywanie**. Dla UHD wybierz **3840 × 2160 (4K UHD)**. Pierwszą próbę w 4K zacznij od 30 FPS.
3. W **SteamVR i dziennik** kliknij **Włącz sterownik AuraVR**, a potem **Uruchom serwer i SteamVR**. Jeśli SteamVR poprosi o konfigurację pokoju, wybierz tryb stojący. Możesz grać na siedząco.
4. Dla aplikacji wybierz **Kod QR dla Androida** w Windows. Na telefonie dotknij **Zeskanuj kod QR z komputera**, potem **Włącz VR**. Włóż telefon poziomo do gogli. Aby użyć przeglądarki, wybierz w Windows **Kod QR dla przeglądarki**.
5. Uruchom grę w Steam. Dotknij ekranu telefonu, aby sprawdzić rozdzielczość, aktywny kodek i FPS. Opcja **Przywróć poprzedni sterownik** przywraca poprzednie gogle.

## Łączenie telefonu

Gdy serwer działa, transmisja jest dostępna w sieci lokalnej. Korzystaj z zaufanej sieci.

- **Kod QR aplikacji** — Aplikacja sprawdza odcisk certyfikatu komputera. Zeskanuj nowy kod po każdym restarcie serwera. Jeśli odcisk się różni, przed ponownym parowaniem sprawdź, czy wybrany adres należy do sieci telefonu. Nie udostępniaj kodu ani linku.
- **Wi-Fi lub tethering USB** — Wybierz właściwy interfejs sieciowy w AuraVR i otwórz link HTTPS z kodu QR. Żyroskop i WebCodecs wymagają bezpiecznego kontekstu w przeglądarce. Serwer używa lokalnego certyfikatu. Jeśli przeglądarka nadal zgłasza problem, wypróbuj tunel ADB na Androidzie.
- **USB z ADB na Androidzie** — Zainstaluj [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), podłącz telefon, włącz debugowanie USB i zatwierdź dostęp. Kliknij **USB (ADB)**, następnie otwórz `http://localhost:8080` na telefonie. Tunel używa adresu `localhost` telefonu z pominięciem certyfikatu HTTPS sieci.

### Test parowania przez QR w Windows

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` sprawdza certyfikat, dostęp do API i wymianę wiadomości WebSocket za pomocą serwera HTTPS AuraVR i prywatnego kanału Windows. Sprawdza też odrzucanie błędnego odcisku i nieprawidłowego klucza sesji.

Aby dodatkowo sprawdzić połączenie TCP komputera, zamknij serwer, skompiluj kod natywny i wykonaj polecenie w katalogu głównym projektu.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Jeśli zawiedzie tylko test sieci, wypróbuj aktualny kod QR na telefonie. Ponowne podpisanie certyfikatu HTTPS przez pośrednika zmienia odcisk. AuraVR musi odrzucić takie połączenie. Zawsze sprawdź też połączenie na telefonie.

## Ustawienia gry

- **Bezpośrednio ze SteamVR** — Sterownik przekazuje klatkę stereoskopową z kompozytora. **3840 × 2160** obejmuje oboje oczu, po **1920 × 2160** na oko. Po zmianie rozdzielczości, odświeżania, pola widzenia lub skali renderowania uruchom ponownie SteamVR z AuraVR.
- **Gry bez VR** — Wybierz monitor lub okno. Powiel obraz dla obu oczu, symuluj głębię przesunięciem poziomym albo zachowaj układ obok siebie (SBS). Rozdzielczość wyjściowa skaluje obraz. Do przechwytywania okna najlepiej użyć trybu okienkowego lub bez ramek.
- **Kodeki wideo** — Kompilacja 0.4.8 dodaje HEVC (H.265) i AV1 do H.264 i JPEG. Zaktualizuj serwer i APK lub otwórz widok VR nowego serwera przez HTTPS.
- **Zgodność** — Zacznij od H.264. Sprawdź HEVC, jeśli oba urządzenia go obsługują. Przed grą w AV1 porównaj FPS i czas kodowania. Komputer potrzebuje kodera Windows Media Foundation, a przeglądarka zgodnego dekodera WebCodecs. Wszystkie gogle korzystają z jednego strumienia. Przy błędzie lub braku obsługi AuraVR próbuje H.264, a potem JPEG. Aktywny kodek widać na panelu serwera i w statystykach gogli.
- **Jakość** — Ustaw 10–250 Mbps dla H.264, HEVC lub AV1. Sprawdź **Ustawienia gogli → Wygładź gradienty** na tle nieba i w ciemnych scenach. Filtr działa też z JPEG, który ma osobny suwak **Jakość JPEG (%)**.
- **Shinecon SC-G06** — Na komputerze wybierz **Soczewki i śledzenie → Profil gogli → Shinecon SC-G06**. Profil korzysta z optycznego kodu QR producenta. Na telefonie w **Ustawienia gogli** wpisz fizyczną przekątną ekranu. Domyślne 6,67 cala odpowiada POCO X6 Pro. [Profil Shinecon](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Optyka** — Na komputerze ustaw profil soczewek, rozstaw źrenic, skalę i aberrację chromatyczną. Na telefonie możesz zmienić metodę śledzenia, wyłączyć korekcję soczewek lub obrócić obraz.
- **Ostrość** — W Windows ustaw **Ostrość** w **Obraz i przechwytywanie**. Na telefonie dotknij obrazu, a następnie **Ostrość**, aby ustawić własną wartość lub wybrać **Ustawienie z PC**. Panel pokazuje wymiary renderowanego obrazu w pikselach. Profil **2712 × 1220 (POCO X6 Pro)** odpowiada ekranowi tego telefonu.
- **Sterowanie** — Dotknij dwukrotnie lub naciśnij `Ctrl + Alt + R`, aby wycentrować widok. `Ctrl + Alt + M` przełącza sterowanie myszą za pomocą żyroskopu poza VR. W SteamVR połącz AuraVR 2K, aby śledzić pozycję kamerą i IMU telefonu.
- **Dźwięk** — Włącz przesyłanie domyślnego wyjścia audio Windows. Dotknij **Włącz VR**, aby rozpocząć odtwarzanie.

<a name="gestures"></a>

## Kontrolery z kamery w SteamVR

1. Na komputerze zaznacz **Zezwól na kontrolery z kamery** w **SteamVR i dziennik** i uruchom SteamVR z AuraVR.
2. Po połączeniu dotknij ekranu i wybierz **Dłonie**. Włącz tylną kamerę i zezwól na dostęp. Użyj zaufanego linku HTTPS lub tunelu USB ADB.
3. Nie zasłaniaj kamery. Dobrze oświetl dłonie i trzymaj je w kadrze. Jeśli strony są odwrócone, wybierz **Zamień lewą i prawą dłoń** na telefonie.
4. Otwórz **Kontrolery z kamery** na telefonie i sprawdź, które dłonie są widoczne oraz jakie przyciski reagują na zginanie i prostowanie palców.
5. **Automatycznie (szeroki kąt, jeśli dostępny)** najpierw otwiera zwykłą tylną kamerę, a potem ultraszerokokątną, jeśli przeglądarka ją rozpoznaje lub pozwala ustawić zoom optyczny poniżej 1×. Widok VR pokazuje aktywny obiektyw. Możesz wybrać **Tylko standardowy tylny aparat** lub numer obiektywu. W POCO X6 Pro domyślne pole widzenia po przekątnej dla szerokiego kąta to 120°. [Dane telefonu](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Gest | Funkcja w SteamVR |
| --- | --- |
| Złącz kciuk z palcem wskazującym | Spust |
| Zaciśnij pięść lub zegnij trzy palce przy włączonym klasycznym chwycie | Chwyt |
| Złącz kciuk z palcem środkowym | X / A |
| Złącz kciuk z palcem serdecznym | Y / B |
| Złącz kciuk z małym palcem i porusz dłonią | Drążek |
| Zegnij palec wskazujący, trzymając kciuk przy małym palcu | Kliknięcie drążka |
| Ułóż lewy palec wskazujący i środkowy w V na pół sekundy | Menu gry |
| Ułóż prawy palec wskazujący i środkowy w V na pół sekundy | System (panel SteamVR) |
| Oprzyj kciuk u nasady palca wskazującego | Dotyk podpórki kciuka |

Kontrolery działają niezależnie. Utrata dłoni zwalnia tylko jej przyciski. AuraVR 2K umożliwia użycie klatek kamery Androida oraz pozycji i orientacji 6DoF z chwili rejestracji. Głębokość dłoni pozostaje przybliżona. Jeśli gra nie przypisuje przycisków, skonfiguruj działania kontrolerów AuraVR w SteamVR.

<a name="tracking"></a>

## Śledzenie głowy 6DoF

### Kamera komputera i żyroskop telefonu (eksperymentalne)

1. W Windows wybierz **Bezpośrednio ze SteamVR → SteamVR i dziennik → Śledzenie ciała kamerą PC**. Panel używa Microsoft Edge WebView2 i lokalnego modelu MediaPipe Pose. Możesz go sprawdzić przed uruchomieniem serwera.
2. Kliknij **Włącz kamerę** i zezwól na dostęp. Ustaw laptop stabilnie i poziomo. Barki i biodra muszą być widoczne także w przysiadzie. W kadrze powinna być jedna osoba.
3. Wpisz w centymetrach początkową odległość poziomą od kamery do tułowia i długość od barku do biodra po tej samej stronie. Domyślne wartości są przykładowe. Zatrzymaj ARCore / OpenVINS na Androidzie, jeśli działa. Kliknij **Wyśrodkuj za 5 s i użyj w SteamVR** i stój nieruchomo przodem do laptopa, aż zobaczysz wartości XYZ.
4. Przesuń się o znaną odległość wzdłuż każdej osi. X rośnie w prawo, Y maleje przy przysiadzie, Z maleje przy zbliżaniu do kamery. Obróć się powoli w miejscu, również tyłem. Przy skokach lub utracie śledzenia sprawdź kadr, oświetlenie i pomiary.
5. Zostaw panel otwarty, podłącz gogle i patrząc na laptop wycentruj widok dwukrotnym dotknięciem lub `Ctrl + Alt + R`. Aby wrócić do ARCore / OpenVINS, kliknij **Zatrzymaj** i wznów śledzenie na Androidzie. Pliki kalibracji są niezależne od kamery komputera.

Telefon mierzy obrót. Kamera szacuje ruch na podstawie środka między barkami i widocznej wielkości tułowia. Obrót bokiem, nachylenie lub zasłonięcie bioder może zmienić głębokość lub przerwać śledzenie. Gdy tułów zniknie, AuraVR zachowuje ostatnią pozycję i korzysta z żyroskopu. Panel sygnalizuje utratę, a ruch wraca stopniowo. Obraz zostaje na komputerze.

#### Ręce i nogi w SteamVR

Pozostaw włączone **Ręce i nogi w SteamVR**. Odsuń się, aż zobaczysz stopy i uniesione ręce. Podgląd zaznacza lewą stronę na zielono, prawą na fioletowo. Przed założeniem gogli sprawdź każdą kończynę oddzielnie.

Komputer pamięta kamerę, oba pomiary i ustawienie kończyn. Po zmianie miejsca sprawdź odległość i wycentruj widok na początku sesji.

Po podłączeniu gogli AuraVR udostępnia siedem trackerów ciała.

- **Talia** — `AURAVR-waist`
- **Łokcie** — `left_elbow` / `right_elbow`
- **Kolana** — `left_knee` / `right_knee`
- **Stopy** — `left_foot` / `right_foot`

Przy włączonej opcji **Dłonie** telefon w pełni kontroluje głębokość, obrót i gesty każdej wykrytej dłoni. **Lewa** i **Prawa** wskazują źródło sygnału. Zniknięcie dłoni zwalnia jej przyciski. Po kilku klatkach kamera komputera może przejąć ruch kontrolera, aż telefon znów wykryje dłoń. Drugi kontroler działa niezależnie.

Włącz **Dłonie tylko z telefonu**, aby zablokować przejęcie dłoni i zachować śledzenie ciała kamerą komputera. Po utracie dłoni przez telefon jej kontroler po chwili przestaje być śledzony. Komputer zapisuje wybór.

Po aktualizacji sterownika Windows uruchom ponownie SteamVR. Jeśli gra obsługuje śledzenie całego ciała (FBT), włącz je, skalibruj awatar zgodnie z instrukcją i w razie potrzeby przypisz powyższe identyfikatory. Gra wybiera animowane części ciała. Jedna kamera jedynie szacuje głębokość i orientację kończyn.

### ARCore & OpenVINS na Androidzie

**[ARCore](https://developers.google.com/ar/devices)** · Korzystaj z aparatu telefonu bez kamery internetowej i plików kalibracji. Śledzenie 6DoF → ARCore → Przetestuj śledzenie na tym telefonie

**OpenVINS** · AuraVR 2K przez OpenVINS łączy dane tylnej kamery, akcelerometru i żyroskopu. Zeskanuj kod QR w aplikacji, aby grać przez Wi-Fi. 6DoF wymaga poprawnej kalibracji kamery i IMU dla danego telefonu i ustawień obrazu. Po włożeniu telefonu do gogli osobno zmierz i zapisz przesunięcie kamery względem oczu. [Instalacja, kalibracja i testy](../../docs/seguimiento-6dof.md)

W Windows **Śledzenie pozycji (6DoF)** w **SteamVR i dziennik** steruje ARCore / OpenVINS podczas sesji. Na Androidzie **Otwórz widok VR** wyświetla grę w aplikacji z 6DoF lub bez. Dostępny jest też Chrome.

Rejestracja stereo dwiema kamerami jest badana pod kątem przyszłej wersji. [Raport Camera2 dla POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Kompilacja

Użyj Windows x64 z .NET 10 SDK i Zig. Jeśli Zig znajduje się w `.buildtools`, skrypt użyje tej kopii.

```powershell
.\build.ps1
```

Wynik kompilacji trafia do `dist\AuraVR`. Do uruchomienia zainstaluj środowiska **.NET 10 Desktop** i **ASP.NET Core 10** dla Windows x64.

<a name="license"></a>

## Licencja

Własny kod AuraVR jest udostępniany na licencji [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`). Możesz go używać, analizować, zmieniać i rozpowszechniać. Udostępniając kompilację, zachowaj informacje licencyjne i zapewnij dostęp do odpowiadającego jej kodu źródłowego na warunkach GPLv3.

[Informacje o innych dostawcach i zezwolenie dotyczące WebView2](../../THIRD-PARTY-NOTICES.md) · [Kompilacja dla Androida](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
**Polski** · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
