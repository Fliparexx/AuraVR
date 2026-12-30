<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · **Italiano** · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Il PC esegue il gioco. Il telefono diventa il visore.**

**Scarica · v0.4.9** &nbsp; [Novità](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Tutte le versioni](https://github.com/Fliparexx/AuraVR/releases)

[![Server Windows x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![App Android ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Schermate](#screenshots) · [Guida rapida](#start) · [Gesti](#gestures) · [Webcam e 6DoF](#tracking) · [Compilazione](#build) · [Licenza](#license)

</div>

Scansiona il codice QR di AuraVR, inserisci il telefono in un visore Cardboard e avvia il gioco in SteamVR. Windows trasmette immagini stereoscopiche e audio via Wi-Fi. Puoi anche trasmettere un monitor o una finestra per giocare su un grande schermo virtuale.

| 🎮 Video | 🖐️ Mani | 🧭 Movimento della testa |
| --- | --- | --- |
| Scegli H.264, HEVC o AV1. Regola risoluzione fino a 4K, bitrate e nitidezza. | La fotocamera posteriore segue ogni mano come un controller indipendente. Unisci pollice e indice per sparare, chiudi il pugno per afferrare. | Il giroscopio del telefono misura la rotazione. Per gli spostamenti usa la webcam del PC oppure OpenVINS con una calibrazione fotocamera–IMU valida. **[ARCore](https://developers.google.com/ar/devices)** · Usa la fotocamera del telefono senza webcam né file di calibrazione. |

## Lingue dell’interfaccia

Server, app Android e visore web supportano le 12 lingue indicate sopra. Al primo avvio usano la lingua di sistema, se disponibile, altrimenti l’inglese.

- **Windows** — Scegli la lingua sotto il titolo AuraVR 2K. Se il pannello della webcam è aperto, chiudilo e riaprilo.
- **Android** — Tocca 🌐 nella schermata iniziale. Il visore integrato usa la lingua dell’app.
- **Browser** — Scegli la lingua nella schermata di avvio. Il browser ricorda la scelta.

Le traduzioni funzionano offline. Alcune sono automatiche. Se [segnali un testo poco chiaro](https://github.com/Fliparexx/AuraVR/issues), indica lingua e schermata.

<a name="screenshots"></a>

## Schermate

In Windows scegli risoluzione, FPS e nitidezza prima di avviare il server. Qui il pannello video è inattivo e l’indirizzo di rete è nascosto.

[![Server Windows con impostazioni di risoluzione, bitrate, nitidezza e audio](../../docs/imagenes/it/servidor-windows.png)](../../docs/imagenes/it/servidor-windows.png)

In Android tocca **Scansiona QR del PC** per l’abbinamento Wi-Fi. Puoi anche aprire il visore o provare il tracciamento 6DoF. Schermata di AuraVR 0.4.9 su un emulatore Android.

<p align="center">
  <a href="../../docs/imagenes/it/conexion-android.png"><img src="../../docs/imagenes/it/conexion-android.png" width="320" alt="Schermata iniziale Android con Wi-Fi, visore e comandi 6DoF"></a>
</p>

<a name="start"></a>

## Guida rapida

1. Scarica ed estrai lo ZIP per Windows. Avvia `AuraVR.Server.exe` dalla cartella estratta. Se compili in locale lo trovi in `dist\AuraVR`.
2. Chiudi SteamVR e scegli la risoluzione in **Video e cattura**. Per UHD seleziona **3840 × 2160 (4K UHD)**. Alla prima prova in 4K parti da 30 FPS.
3. In **SteamVR e registro** fai clic su **Attiva driver AuraVR**, poi su **Avvia server e SteamVR**. Se SteamVR chiede di configurare la stanza, scegli la modalità solo in piedi. Puoi giocare da seduto.
4. Per l’app scegli **QR per Android** in Windows. Sul telefono tocca **Scansiona QR del PC**, poi **Avvia VR**. Inserisci il telefono in orizzontale nel visore. Per il browser scegli invece **QR per browser** in Windows.
5. Avvia il gioco da Steam. Tocca lo schermo del telefono per verificare risoluzione, codec e FPS ricevuti. Per tornare al visore precedente scegli **Ripristina driver precedente**.

## Collegamento del telefono

Il flusso è accessibile dalla rete locale mentre il server è attivo. Usa una rete fidata.

- **QR dell’app** — L’app verifica l’impronta del certificato del PC. Scansiona il nuovo QR a ogni riavvio del server. Se l’impronta non coincide, verifica che l’indirizzo selezionato appartenga alla rete del telefono prima di ripetere l’abbinamento. Non condividere il QR o il link.
- **Wi-Fi o tethering USB** — Scegli l’interfaccia di rete in AuraVR e apri il link HTTPS del QR. Giroscopio e WebCodecs richiedono un contesto sicuro nel browser. Il server usa un certificato locale. Se la pagina risulta ancora non sicura, prova il tunnel ADB di Android.
- **USB ADB su Android** — Installa [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), collega il telefono, abilita e autorizza il debug USB e premi **USB (ADB)**. Apri `http://localhost:8080` sul telefono. Il tunnel usa il `localhost` del telefono ed evita il certificato HTTPS della rete.

### Verifica del QR in Windows

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` usa il server HTTPS di AuraVR e un canale privato di Windows per verificare certificato, accesso all’API e messaggi WebSocket. Controlla anche che un’impronta errata e una chiave di sessione non valida vengano rifiutate.

Per provare anche la connessione TCP del PC, chiudi il server, compila il componente nativo ed esegui il comando dalla radice del progetto.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Se fallisce solo il test di rete, prova il QR attuale sul telefono. Se un intermediario firma di nuovo il certificato HTTPS ne cambia l’impronta. AuraVR deve rifiutare la connessione. Verifica sempre l’abbinamento sul telefono.

## Impostazioni di gioco

- **SteamVR diretto** — Il driver invia un fotogramma stereoscopico del compositore. **3840 × 2160** copre entrambi gli occhi, **1920 × 2160** per occhio. Riavvia SteamVR da AuraVR dopo aver modificato risoluzione, frequenza, campo visivo o scala di rendering.
- **Giochi senza VR** — Seleziona un monitor o una finestra. Duplica l’immagine per entrambi gli occhi, simula la profondità con uno scostamento orizzontale o mantieni la sorgente affiancata (SBS). La risoluzione di uscita ridimensiona la cattura. Per la finestra preferisci la modalità in finestra o senza bordi.
- **Codec video** — La build 0.4.8 aggiunge HEVC (H.265) e AV1 a H.264 e JPEG. Aggiorna server e APK oppure apri il visore web del server aggiornato via HTTPS.
- **Compatibilità** — Inizia con H.264, poi prova HEVC se entrambi i dispositivi lo supportano. Confronta FPS e tempi di codifica prima di giocare in AV1. Servono un codificatore Windows Media Foundation sul PC e un decodificatore WebCodecs compatibile nel visore. Tutti i visori condividono il flusso. In caso di errore o incompatibilità AuraVR prova H.264, poi JPEG. Pannello e statistiche del visore indicano il codec attivo.
- **Qualità** — Imposta 10–250 Mbps per H.264, HEVC o AV1. Prova **Impostazioni visore → Uniforma le sfumature** su cieli e scene scure. Il filtro funziona anche con JPEG, che ha il proprio cursore **Qualità JPEG (%)**.
- **Shinecon SC-G06** — Sul PC scegli **Lenti e tracciamento → Profilo visore → Shinecon SC-G06**. Il profilo usa il QR ottico del produttore. Sul telefono indica la diagonale fisica dello schermo in **Impostazioni visore**. Il valore iniziale di 6,67 pollici si riferisce al POCO X6 Pro. [Profilo Shinecon](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Ottica** — Regola profilo delle lenti, distanza interpupillare, scala e aberrazione cromatica dal PC. Sul telefono cambia metodo di tracciamento, disattiva la correzione delle lenti o ruota l’immagine.
- **Nitidezza** — Regola **Nitidezza** in **Video e cattura** su Windows. Sul telefono tocca l’immagine, poi **Nitidezza** per impostare un valore locale oppure **Usa valore del PC**. Il pannello indica le dimensioni in pixel del rendering. Il profilo **2712 × 1220 (POCO X6 Pro)** corrisponde allo schermo del telefono.
- **Comandi** — Tocca due volte o premi `Ctrl + Alt + R` per ricentrare. `Ctrl + Alt + M` attiva o sospende il mouse giroscopico nei giochi senza VR. In SteamVR collega AuraVR 2K per rilevare la posizione con fotocamera e IMU Android.
- **Audio** — Attiva l’audio del PC per trasmettere l’uscita predefinita di Windows. Tocca **Avvia VR** per avviare la riproduzione.

<a name="gestures"></a>

## Controller tramite fotocamera in SteamVR

1. Sul PC spunta **Consenti controller con fotocamera** in **SteamVR e registro** e avvia SteamVR da AuraVR.
2. Nel visore connesso tocca lo schermo e scegli **Mani**. Attiva la fotocamera posteriore e autorizza l’accesso. Usa un link HTTPS fidato o il tunnel USB ADB.
3. Lascia libera la fotocamera e tieni le mani illuminate e inquadrate. Se i lati sono invertiti seleziona **Scambia mano destra e sinistra** sul telefono.
4. Apri **Controller con fotocamera** sul telefono per vedere quali mani sono visibili e quali pulsanti attivano piegando o distendendo le dita.
5. **Auto (grandangolo se disponibile)** apre prima la fotocamera standard e passa all’ultragrandangolare se il browser la identifica o consente uno zoom ottico inferiore a 1×. Il visore indica l’obiettivo attivo. Puoi scegliere **Solo fotocamera posteriore standard** o un obiettivo numerato. Sul POCO X6 Pro il campo diagonale iniziale del grandangolo è di 120°. [Specifiche del telefono](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Gesto | Comando SteamVR |
| --- | --- |
| Unisci pollice e indice | Grilletto |
| Chiudi il pugno o piega tre dita con la presa classica attiva | Presa |
| Unisci pollice e medio | X / A |
| Unisci pollice e anulare | Y / B |
| Unisci pollice e mignolo e muovi la mano | Joystick |
| Piega l’indice tenendo uniti pollice e mignolo | Clic del joystick |
| Forma una V con indice e medio sinistri per mezzo secondo | Menu di gioco |
| Forma una V con indice e medio destri per mezzo secondo | Sistema (pannello SteamVR) |
| Appoggia il pollice alla base dell’indice | Contatto sul poggiapollice |

Ogni controller è indipendente. Se una mano scompare si rilasciano solo i suoi pulsanti. Con AuraVR 2K i controller possono usare i fotogrammi della fotocamera Android e la posa 6DoF all’istante della cattura. La profondità resta approssimativa. Se il gioco non assegna i pulsanti, configura le azioni dei controller AuraVR nelle impostazioni SteamVR.

<a name="tracking"></a>

## Tracciamento della testa a 6DoF

### Webcam del PC e giroscopio del telefono (sperimentale)

1. In Windows scegli **SteamVR diretto → SteamVR e registro → Tracciamento corpo con webcam**. Il pannello usa Microsoft Edge WebView2 e il modello locale MediaPipe Pose. Puoi provarlo prima di avviare il server.
2. Premi **Attiva fotocamera** e concedi l’accesso. Tieni il portatile fermo e in piano. Inquadra spalle e fianchi anche quando ti accovacci. Deve essere visibile una sola persona.
3. Inserisci in centimetri la distanza orizzontale iniziale fra webcam e busto e la lunghezza dalla spalla all’anca dello stesso lato. I valori iniziali sono esempi. Arresta ARCore / OpenVINS su Android se attivo. Premi **Centra tra 5 s e usa in SteamVR** e resta immobile di fronte al portatile fino alla comparsa dei valori XYZ.
4. Spostati di una distanza nota su ciascun asse. X aumenta verso destra, Y diminuisce quando ti abbassi e Z diminuisce avvicinandoti alla webcam. Gira lentamente su te stesso fino a dare le spalle. Se i valori oscillano o perdi il tracciamento, controlla inquadratura, luce e misure.
5. Lascia aperto il pannello, collega il visore e ricentra guardando il portatile con un doppio tocco o `Ctrl + Alt + R`. Per tornare a ARCore / OpenVINS premi **Ferma** e riavvia il tracciamento su Android. La webcam è indipendente dai file di calibrazione.

Il telefono misura la rotazione. La webcam stima lo spostamento dal punto medio fra le spalle e dalla dimensione apparente del busto. Girarsi di lato, inclinarsi o coprire i fianchi può alterare la profondità o interrompere il tracciamento. Se il busto scompare, AuraVR mantiene l’ultima posizione e il giroscopio resta attivo. Il pannello segnala la perdita e il movimento riprende gradualmente. Le immagini restano sul PC.

#### Braccia e gambe in SteamVR

Lascia attivo **Braccia e gambe in SteamVR**. Arretra finché si vedono piedi e mani alzate. Nell’anteprima la sinistra è verde e la destra viola. Prova ogni arto prima di indossare il visore.

Il PC ricorda webcam, misure e impostazione degli arti. Ricontrolla la distanza se cambi posto e ricentra a ogni sessione.

Con il visore collegato AuraVR pubblica sette tracker corporei.

- **Vita** — `AURAVR-waist`
- **Gomiti** — `left_elbow` / `right_elbow`
- **Ginocchia** — `left_knee` / `right_knee`
- **Piedi** — `left_foot` / `right_foot`

Con **Mani** il telefono controlla profondità, rotazione e gesti di ciascuna mano rilevata. **Sinistra** e **Destra** indicano la sorgente dei controller. Quando una mano scompare i pulsanti si rilasciano. Dopo vari fotogrammi la webcam può muovere quel controller finché il telefono ritrova la mano. L’altro resta indipendente.

Attiva **Mani solo dal telefono** per evitare il passaggio alla webcam mantenendo il tracciamento del corpo. Se il telefono perde una mano, il controller perde il tracciamento dopo una breve pausa. Il PC ricorda la scelta.

Riavvia SteamVR dopo aver aggiornato il driver Windows. Nei giochi con tracciamento del corpo intero (FBT), attivalo, calibra l’avatar e assegna gli identificatori sopra se richiesto. Il gioco decide quali parti animare. Una sola webcam può solo stimare profondità e orientamento degli arti.

### ARCore & OpenVINS su Android

**[ARCore](https://developers.google.com/ar/devices)** · Usa la fotocamera del telefono senza webcam né file di calibrazione. Tracciamento 6DoF → ARCore → Prova il tracciamento su questo telefono

**OpenVINS** · AuraVR 2K usa OpenVINS per combinare fotocamera posteriore, accelerometro e giroscopio. Scansiona il QR di connessione nell’app per giocare via Wi-Fi. Il 6DoF richiede una calibrazione fotocamera–IMU valida per il telefono e le impostazioni di cattura. Misura e salva separatamente lo scostamento fotocamera–occhi con il telefono nel visore. [Installazione, calibrazione e prove](../../docs/seguimiento-6dof.md)

In Windows **Tracciamento posizione (6DoF)** in **SteamVR e registro** controlla ARCore / OpenVINS durante la sessione. Su Android **Apri visore** mostra il gioco nell’app con o senza 6DoF. Puoi anche usare Chrome.

La cattura stereo con due fotocamere è allo studio per una versione futura. [Rapporto Camera2 del POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Compilazione

Usa Windows x64 con .NET 10 SDK e Zig. Lo script usa Zig in `.buildtools` se disponibile.

```powershell
.\build.ps1
```

La compilazione genera `dist\AuraVR`. Per eseguirla installa i runtime **.NET 10 Desktop** e **ASP.NET Core 10** su Windows x64.

<a name="license"></a>

## Licenza

Il codice originale di AuraVR è distribuito con licenza [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`). Puoi usarlo, studiarlo, modificarlo e condividerlo. Se distribuisci una build, conserva gli avvisi e rendi disponibile il codice sorgente corrispondente secondo la GPLv3.

[Avvisi di terze parti e permesso per WebView2](../../THIRD-PARTY-NOTICES.md) · [Compilazione per Android](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · **Italiano** · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
