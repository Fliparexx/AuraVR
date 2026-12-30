<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · **Português (Brasil)**<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Seu PC roda o jogo. Seu celular vira o visor.**

**Baixar · v0.4.9** &nbsp; [Novidades](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Todas as versões](https://github.com/Fliparexx/AuraVR/releases)

[![Servidor Windows x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Aplicativo Android ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Capturas de tela](#screenshots) · [Primeiros passos](#start) · [Gestos](#gestures) · [Webcam e 6DoF](#tracking) · [Compilação](#build) · [Licença](#license)

</div>

Escaneie o QR Code do AuraVR, encaixe o celular em um visor Cardboard e abra o jogo no SteamVR. O Windows transmite a imagem estereoscópica e o áudio por Wi-Fi. Você também pode transmitir um monitor ou uma janela para jogar em uma tela virtual grande.

| 🎮 Vídeo | 🖐️ Mãos | 🧭 Movimentos da cabeça |
| --- | --- | --- |
| Escolha H.264, HEVC ou AV1. Ajuste a resolução até 4K, a taxa de bits e a nitidez. | A câmera traseira rastreia cada mão como um controle independente. Junte o polegar e o indicador para disparar e feche o punho para segurar. | O giroscópio mede a rotação. Para rastrear a posição, use a webcam do PC ou o OpenVINS com uma calibração válida da câmera e da IMU. **[ARCore](https://developers.google.com/ar/devices)** · Use a câmera do celular sem webcam nem arquivos de calibração. |

## Idiomas da interface

O servidor, o aplicativo Android e o visor web oferecem os 12 idiomas acima. No primeiro uso, adotam o idioma do sistema se estiver disponível. Caso contrário, usam o inglês.

- **Windows** — Escolha o idioma abaixo do título AuraVR 2K. Se o painel da webcam já estiver aberto, feche-o e abra novamente.
- **Android** — Toque em 🌐 na tela inicial. O visor integrado segue o idioma do aplicativo.
- **Navegador** — Escolha o idioma na tela inicial. O navegador salva sua preferência.

As traduções funcionam offline. Parte delas é automática. Ao [relatar um texto confuso](https://github.com/Fliparexx/AuraVR/issues), informe o idioma e a tela.

<a name="screenshots"></a>

## Capturas de tela

No Windows, escolha a resolução, os FPS e a nitidez antes de iniciar o servidor. A captura mostra o painel de vídeo inativo, com o endereço de rede oculto.

[![Servidor Windows com ajustes de resolução, taxa de bits, nitidez e áudio](../../docs/imagenes/pt-BR/servidor-windows.png)](../../docs/imagenes/pt-BR/servidor-windows.png)

No Android, toque em **Ler QR code do PC** para parear via Wi-Fi. Nessa tela você também pode abrir o visor ou testar o rastreamento 6DoF. Captura do AuraVR 0.4.9 em um emulador Android.

<p align="center">
  <a href="../../docs/imagenes/pt-BR/conexion-android.png"><img src="../../docs/imagenes/pt-BR/conexion-android.png" width="320" alt="Tela inicial do Android com pareamento Wi-Fi, visor e controles 6DoF"></a>
</p>

<a name="start"></a>

## Primeiros passos

1. Baixe e extraia o ZIP do Windows. Execute `AuraVR.Server.exe` na pasta extraída. Se compilar localmente, procure o arquivo em `dist\AuraVR`.
2. Com o SteamVR fechado, escolha a resolução em **Vídeo e captura**. Para UHD, selecione **3840 × 2160 (4K UHD)**. Comece com 30 FPS se for seu primeiro teste em 4K.
3. Em **SteamVR e registros**, clique em **Ativar driver AuraVR** e depois em **Iniciar servidor e SteamVR**. Se o SteamVR pedir para configurar o ambiente, escolha a opção de jogar em pé. Você pode jogar sentado.
4. Para usar o aplicativo, escolha **QR para Android** no Windows. No celular toque em **Ler QR code do PC** e depois em **Entrar em VR**. Coloque o celular na horizontal dentro do visor. Para o navegador, escolha **QR para o navegador** no Windows.
5. Abra o jogo pelo Steam. Toque na tela do celular para conferir a resolução, o codec e os FPS recebidos. Para voltar ao visor anterior, selecione **Restaurar driver anterior**.

## Conexão do celular

A transmissão fica acessível pela rede local enquanto o servidor estiver ativo. Use uma rede confiável.

- **QR Code do aplicativo** — O aplicativo confere a impressão digital do certificado do PC. Escaneie o novo código sempre que reiniciar o servidor. Se a impressão não coincidir, verifique se o endereço selecionado pertence à rede do celular antes de parear novamente. Não compartilhe o código nem o link.
- **Wi-Fi ou compartilhamento via USB** — Escolha a interface correspondente no AuraVR e abra o link HTTPS do QR Code. O navegador exige um contexto seguro para o giroscópio e o WebCodecs. O servidor usa um certificado local. Se o navegador ainda indicar que a página é insegura, tente o túnel ADB no Android.
- **USB com ADB no Android** — Instale o [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), conecte o celular, ative e autorize a depuração USB e clique em **USB (ADB)**. Abra `http://localhost:8080` no celular. O túnel usa o `localhost` do próprio aparelho sem passar pelo certificado HTTPS da rede.

### Testar o pareamento por QR Code no Windows

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` usa o servidor HTTPS do AuraVR e um canal privado do Windows para verificar o certificado, o acesso à API e as mensagens WebSocket. Também confirma a rejeição de uma impressão digital incorreta e de uma chave de sessão inválida.

Para testar também a conexão TCP do PC, feche o servidor, compile o componente nativo e execute este comando na raiz do projeto.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Se apenas o teste de rede falhar, tente o QR Code atual no celular. Um intermediário que assina novamente o certificado HTTPS muda a impressão digital. O AuraVR deve recusar essa conexão. Confira sempre no próprio celular.

## Configurações de jogo

- **SteamVR direto** — O driver envia um quadro estereoscópico do compositor. A resolução **3840 × 2160** inclui os dois olhos, com **1920 × 2160** por olho. Reinicie o SteamVR pelo AuraVR após alterar resolução, frequência, campo de visão ou escala de renderização do visor.
- **Jogos sem VR** — Escolha um monitor ou uma janela. Duplique a imagem para os dois olhos, simule profundidade com deslocamento horizontal ou mantenha uma fonte lado a lado (SBS). A resolução de saída redimensiona a captura. Para capturar uma janela, prefira o modo janela ou sem bordas.
- **Codecs de vídeo** — A compilação 0.4.8 acrescenta HEVC (H.265) e AV1 ao H.264 e JPEG. Atualize o servidor e o APK ou abra o visor web do servidor atualizado por HTTPS.
- **Compatibilidade** — Comece com H.264 e teste HEVC se ambos os dispositivos forem compatíveis. Compare os FPS e o tempo de codificação antes de jogar com AV1. O PC precisa de um codificador Windows Media Foundation e o visor de um decodificador WebCodecs compatível. Todos os visores compartilham a transmissão. Em caso de falha ou incompatibilidade, o AuraVR tenta H.264 e depois JPEG. Veja o codec ativo no servidor e nas estatísticas do visor.
- **Qualidade** — Defina de 10 a 250 Mbps para H.264, HEVC ou AV1. Experimente **Ajustes dos óculos → Suavizar degradês** em cenas escuras e no céu. O filtro também funciona em JPEG, com controle próprio em **Qualidade JPEG (%)**.
- **Shinecon SC-G06** — No PC, escolha **Lentes e rastreamento → Perfil dos óculos → Shinecon SC-G06**. O perfil usa o QR Code óptico do fabricante. No celular, informe a diagonal física da tela em **Ajustes dos óculos**. O padrão de 6,67 polegadas corresponde ao POCO X6 Pro. [Perfil Shinecon](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Óptica** — Ajuste perfil de lentes, distância interpupilar, escala e aberração cromática no PC. No celular, altere o método de rastreamento, desative a correção de lentes ou gire a imagem.
- **Nitidez** — Regule **Nitidez** em **Vídeo e captura** no Windows. No celular toque na imagem e em **Nitidez** para usar um valor local ou selecione **Usar ajuste do PC**. O painel mostra as dimensões renderizadas em pixels. O perfil **2712 × 1220 (POCO X6 Pro)** corresponde à tela desse modelo.
- **Comandos** — Toque duas vezes ou pressione `Ctrl + Alt + R` para recentralizar. `Ctrl + Alt + M` ativa ou pausa o mouse por giroscópio nos jogos sem VR. No SteamVR, conecte o AuraVR 2K para rastrear a posição com a câmera e a IMU do Android.
- **Áudio** — Ative o áudio do PC para transmitir a saída padrão do Windows. Toque em **Entrar em VR** para iniciar a reprodução.

<a name="gestures"></a>

## Controles por câmera no SteamVR

1. No PC marque **Permitir controles pela câmera** em **SteamVR e registros** e inicie o SteamVR pelo AuraVR.
2. No visor conectado, toque na tela e em **Mãos**. Ative a câmera traseira e permita o acesso. Use um link HTTPS confiável ou o túnel USB ADB.
3. Não cubra a câmera. Mantenha as mãos bem iluminadas e dentro do enquadramento. Se os lados estiverem invertidos, escolha **Trocar mão esquerda e direita** no celular.
4. Abra **Controles pela câmera** no celular para conferir quais mãos estão visíveis e quais botões são acionados ao dobrar ou soltar os dedos.
5. **Automática (grande angular se disponível)** começa com a câmera traseira padrão e usa a ultra-angular se o navegador conseguir identificá-la ou permitir zoom óptico abaixo de 1×. O visor mostra a lente ativa. Você também pode escolher **Somente câmera traseira padrão** ou uma lente numerada. No POCO X6 Pro, o campo de visão diagonal inicial da grande-angular é de 120°. [Especificações do celular](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Gesto | Comando no SteamVR |
| --- | --- |
| Juntar polegar e indicador | Gatilho |
| Fechar o punho ou dobrar três dedos com a pegada clássica ativada | Agarrar |
| Juntar polegar e dedo médio | X / A |
| Juntar polegar e anelar | Y / B |
| Juntar polegar e mindinho e mover a mão | Analógico |
| Dobrar o indicador mantendo polegar e mindinho juntos | Clique do analógico |
| Fazer um V com indicador e médio da mão esquerda por meio segundo | Menu do jogo |
| Fazer um V com indicador e médio da mão direita por meio segundo | Sistema (painel do SteamVR) |
| Apoiar o polegar na base do indicador | Toque no apoio do polegar |

Os controles funcionam separadamente. Quando uma mão some, só os botões dela são soltos. Com o AuraVR 2K, os controles podem usar os quadros da câmera Android e a pose 6DoF do instante da captura. A profundidade da mão continua aproximada. Se o jogo não atribuir os botões, mapeie as ações dos controles AuraVR no SteamVR.

<a name="tracking"></a>

## Rastreamento da cabeça em 6DoF

### Webcam do PC e giroscópio do celular (experimental)

1. No Windows selecione **SteamVR direto → SteamVR e registros → Rastrear corpo pela webcam**. O painel usa Microsoft Edge WebView2 e o modelo local MediaPipe Pose. Você pode testá-lo antes de iniciar o servidor.
2. Clique em **Ativar câmera** e permita o acesso. Mantenha o notebook fixo e nivelado. Enquadre ombros e quadris mesmo ao agachar. Só uma pessoa deve aparecer.
3. Informe em centímetros a distância horizontal inicial da câmera ao tronco e a medida do ombro ao quadril do mesmo lado. Os valores iniciais são exemplos. Pare o rastreamento ARCore / OpenVINS no Android se estiver ativo. Clique em **Centralizar em 5 s e usar no SteamVR**, vire-se para o notebook e fique parado até aparecerem os valores XYZ.
4. Percorra uma distância conhecida em cada eixo. X aumenta à sua direita, Y diminui ao agachar e Z diminui ao se aproximar da câmera. Gire devagar no lugar, inclusive de costas. Se os valores oscilarem ou o rastreamento falhar, confira enquadramento, luz e medidas.
5. Deixe o painel aberto, conecte o visor e recentralize olhando para o notebook com dois toques ou `Ctrl + Alt + R`. Para voltar ao ARCore / OpenVINS clique em **Parar** e reinicie o rastreamento no Android. Os arquivos de calibração são independentes da webcam.

O celular mede a rotação. A webcam estima o deslocamento pelo ponto médio entre os ombros e o tamanho aparente do tronco. Virar de lado, inclinar-se ou cobrir os quadris pode alterar a profundidade ou interromper o rastreamento. Se perder o tronco, o AuraVR mantém a última posição e o giroscópio ativo. O painel avisa e o movimento volta aos poucos. As imagens ficam no PC.

#### Braços e pernas no SteamVR

Mantenha **Braços e pernas no SteamVR** ativado. Afaste-se até enquadrar pés e mãos levantadas. A prévia mostra seu lado esquerdo em verde e o direito em violeta. Teste cada membro antes de colocar o visor.

O PC salva a câmera, as duas medidas e a opção de braços e pernas. Confira a distância se mudar de lugar e recentralize a cada sessão.

Com o visor conectado, o AuraVR disponibiliza sete rastreadores corporais.

- **Cintura** — `AURAVR-waist`
- **Cotovelos** — `left_elbow` / `right_elbow`
- **Joelhos** — `left_knee` / `right_knee`
- **Pés** — `left_foot` / `right_foot`

Com **Mãos**, o celular controla a profundidade, a rotação e os gestos de cada mão detectada. **Esquerda** e **Direita** mostram a origem de cada controle. Se uma mão sumir, os botões dela são soltos. Após vários quadros sem detecção, a webcam pode mover esse controle até o celular reencontrar a mão. O outro continua independente.

Ative **Mãos apenas pelo celular** para impedir essa troca e manter o corpo na webcam. Se o celular perder uma mão, o controle fica sem rastreamento após uma breve pausa. O PC salva essa escolha.

Reinicie o SteamVR após atualizar o driver do Windows. Se o jogo aceitar rastreamento de corpo inteiro (FBT), ative-o, calibre o avatar conforme as instruções e atribua os identificadores acima se solicitado. Cada jogo decide quais partes animar. Uma câmera só permite estimar a profundidade e a orientação dos membros.

### ARCore & OpenVINS no Android

**[ARCore](https://developers.google.com/ar/devices)** · Use a câmera do celular sem webcam nem arquivos de calibração. Rastreamento 6DoF → ARCore → Testar rastreamento neste celular

**OpenVINS** · O AuraVR 2K usa OpenVINS para combinar câmera traseira, acelerômetro e giroscópio. Escaneie o QR Code de conexão no aplicativo para jogar via Wi-Fi. O 6DoF exige calibração câmera–IMU válida para o aparelho e os parâmetros de captura. Meça e salve separadamente o deslocamento da câmera em relação aos olhos com o celular no visor. [Instalação, calibração e testes](../../docs/seguimiento-6dof.md)

No Windows, **Rastreamento de posição (6DoF)** em **SteamVR e registros** controla o ARCore / OpenVINS durante a sessão. No Android, **Abrir visor** mostra o jogo no aplicativo com ou sem 6DoF. O Chrome também funciona.

A captura estéreo com duas câmeras está em estudo para uma versão futura. [Relatório Camera2 do POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Compilação

Use Windows x64 com o SDK do .NET 10 e Zig. O script usa o Zig de `.buildtools` se disponível.

```powershell
.\build.ps1
```

A compilação gera `dist\AuraVR`. Para rodar o servidor, instale os runtimes **.NET 10 Desktop** e **ASP.NET Core 10** no Windows x64.

<a name="license"></a>

## Licença

O código próprio do AuraVR usa a licença [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`). Você pode usar, estudar, modificar e compartilhar o código. Se distribuir uma compilação, mantenha os avisos e disponibilize o código-fonte correspondente nos termos da GPLv3.

[Avisos de terceiros e permissão para WebView2](../../THIRD-PARTY-NOTICES.md) · [Compilação para Android](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · [Français](fr.md) · [Italiano](it.md) · [Deutsch](de.md) · **Português (Brasil)**<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
