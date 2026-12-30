<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · **Français** · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

<h1><img src="../../docs/imagenes/auravr-portada.jpg" width="100%" alt="AuraVR 2K"></h1>

**Votre PC fait tourner le jeu. Votre téléphone devient le casque.**

**Télécharger · v0.4.9** &nbsp; [Nouveautés](https://github.com/Fliparexx/AuraVR/releases/tag/v0.4.9) · [Toutes les versions](https://github.com/Fliparexx/AuraVR/releases)

[![Serveur Windows x64 (ZIP)](../../docs/imagenes/descarga-windows.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-win-x64.zip)
[![Application Android ARM64 (APK)](../../docs/imagenes/descarga-android.svg)](https://github.com/Fliparexx/AuraVR/releases/download/v0.4.9/AuraVR-v0.4.9-android-arm64.apk)

[Captures](#screenshots) · [Démarrage rapide](#start) · [Gestes](#gestures) · [Webcam et 6DoF](#tracking) · [Compilation](#build) · [Licence](#license)

</div>

Scannez le QR code d’AuraVR, glissez votre téléphone dans un casque Cardboard et lancez un jeu SteamVR. Windows transmet l’image stéréoscopique et le son en Wi-Fi. Vous pouvez aussi diffuser un écran ou une fenêtre pour jouer sur un grand écran virtuel.

| 🎮 Vidéo | 🖐️ Mains | 🧭 Suivi de la tête |
| --- | --- | --- |
| Choisissez H.264, HEVC ou AV1. Réglez la résolution jusqu’en 4K, le débit et la netteté. | La caméra arrière suit chaque main comme une manette indépendante. Pincez le pouce et l’index pour tirer, fermez le poing pour saisir. | Le gyroscope du téléphone mesure la rotation. Pour les déplacements, utilisez la webcam du PC ou OpenVINS avec un étalonnage caméra–IMU valide. **[ARCore](https://developers.google.com/ar/devices)** · Utilisez la caméra du téléphone sans webcam ni fichiers de calibrage. |

## Langues de l’interface

Le serveur, l’application Android et le lecteur web proposent les 12 langues ci-dessus. Au premier lancement, ils utilisent la langue du système si elle est disponible, sinon l’anglais.

- **Windows** — Choisissez la langue sous le titre AuraVR 2K. Si le panneau de la webcam est ouvert, fermez-le puis rouvrez-le.
- **Android** — Touchez 🌐 sur l’écran d’accueil. Le lecteur intégré reprend la langue de l’application.
- **Navigateur** — Choisissez la langue sur l’écran de démarrage. Le navigateur mémorise votre choix.

Les traductions fonctionnent hors ligne. Certaines sont automatiques. Pour [signaler un texte peu clair](https://github.com/Fliparexx/AuraVR/issues), précisez la langue et l’écran concernés.

<a name="screenshots"></a>

## Captures

Sous Windows, réglez la résolution, la fréquence d’images et la netteté avant de démarrer le serveur. Le panneau vidéo est ici au repos et l’adresse réseau est masquée.

[![Serveur Windows avec réglages de résolution, de débit, de netteté et de son](../../docs/imagenes/fr/servidor-windows.png)](../../docs/imagenes/fr/servidor-windows.png)

Sous Android, touchez **Scanner le QR du PC** pour associer le téléphone en Wi-Fi. Vous pouvez aussi ouvrir le lecteur ou tester le suivi 6DoF. Capture d’AuraVR 0.4.9 sur un émulateur Android.

<p align="center">
  <a href="../../docs/imagenes/fr/conexion-android.png"><img src="../../docs/imagenes/fr/conexion-android.png" width="320" alt="Accueil Android avec connexion Wi-Fi, lecteur et commandes 6DoF"></a>
</p>

<a name="start"></a>

## Démarrage rapide

1. Téléchargez et décompressez le ZIP Windows. Exécutez `AuraVR.Server.exe` depuis le dossier extrait. En cas de compilation locale, le fichier se trouve dans `dist\AuraVR`.
2. Fermez SteamVR et choisissez la résolution dans **Vidéo et capture**. Pour l’UHD, sélectionnez **3840 × 2160 (4K UHD)**. Commencez à 30 FPS pour un premier essai en 4K.
3. Dans **SteamVR et journal**, cliquez sur **Activer le pilote AuraVR** puis sur **Démarrer le serveur et SteamVR**. Si SteamVR demande de configurer la pièce, choisissez le mode debout uniquement. Vous pouvez jouer assis.
4. Pour utiliser l’application, sélectionnez **QR pour Android** sous Windows. Sur le téléphone, touchez **Scanner le QR du PC** puis **Entrer en VR**. Placez le téléphone à l’horizontale dans le casque. Pour le navigateur, choisissez plutôt **QR pour navigateur** sous Windows.
5. Lancez le jeu depuis Steam. Touchez l’écran du téléphone pour vérifier la résolution, le codec actif et les FPS. Sélectionnez **Restaurer le pilote précédent** pour revenir au casque précédent.

## Connexion du téléphone

Le flux est accessible sur le réseau local tant que le serveur fonctionne. Utilisez un réseau de confiance.

- **QR code de l’application** — L’application vérifie l’empreinte du certificat du PC. Scannez le nouveau code à chaque redémarrage du serveur. Si l’empreinte diffère, vérifiez que l’adresse choisie appartient au réseau du téléphone avant de refaire l’association. Ne partagez ni le code ni son lien.
- **Wi-Fi ou partage de connexion USB** — Choisissez l’interface réseau correspondante dans AuraVR et ouvrez le lien HTTPS du QR code. Le navigateur exige un contexte sécurisé pour le gyroscope et WebCodecs. Le serveur utilise un certificat local. Si le navigateur signale encore un problème de sécurité, essayez le tunnel ADB sous Android.
- **USB avec ADB sous Android** — Installez [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), branchez le téléphone, activez et autorisez le débogage USB, puis cliquez sur **USB (ADB)**. Ouvrez `http://localhost:8080` sur le téléphone. Le tunnel passe par le `localhost` du téléphone sans utiliser le certificat HTTPS du réseau.

### Tester l’association par QR code sous Windows

`AppQrAuthenticatesInfoAndExchangesControlsOverPinnedWebSocket` vérifie le certificat, l’accès à l’API et les échanges WebSocket via le serveur HTTPS d’AuraVR et un canal privé Windows. Le test vérifie aussi le rejet d’une empreinte incorrecte et d’une clé de session invalide.

Pour tester également la connexion TCP du PC, fermez le serveur, compilez le composant natif et exécutez cette commande à la racine du projet.

```powershell
$env:AURAVR_TEST_QR_LAN = '1'
try {
    dotnet test tests/AuraVR.Tests/AuraVR.Tests.csproj -c Release --filter FullyQualifiedName~AppQrAuthenticates
} finally {
    Remove-Item Env:AURAVR_TEST_QR_LAN
}
```

Si seul le test réseau échoue, essayez le QR code actuel sur le téléphone. Un intermédiaire qui signe à nouveau le certificat HTTPS modifie son empreinte. AuraVR doit alors refuser la connexion. Vérifiez toujours l’association sur le téléphone.

## Réglages de jeu

- **SteamVR en direct** — Le pilote transmet une image stéréoscopique du compositeur. **3840 × 2160** couvre les deux yeux, soit **1920 × 2160** par œil. Relancez SteamVR depuis AuraVR après avoir modifié la résolution du casque, la fréquence de rafraîchissement, le champ de vision ou l’échelle de rendu.
- **Jeux sans VR** — Choisissez un écran ou une fenêtre. Dupliquez l’image pour les deux yeux, simulez la profondeur par décalage horizontal ou conservez une source côte à côte (SBS). La résolution de sortie redimensionne la capture. Pour une fenêtre, privilégiez le mode fenêtré ou sans bordure.
- **Codecs vidéo** — La compilation 0.4.8 ajoute HEVC (H.265) et AV1 aux formats H.264 et JPEG. Mettez à jour le serveur et l’APK ou ouvrez le lecteur web du serveur à jour en HTTPS.
- **Compatibilité** — Commencez par H.264. Essayez HEVC si les deux appareils le permettent. Comparez les FPS et le temps d’encodage avant de jouer en AV1. Il faut un encodeur Windows Media Foundation sur le PC et un décodeur WebCodecs compatible dans le lecteur. Tous les lecteurs partagent un flux. En cas d’échec ou d’incompatibilité, AuraVR essaie H.264 puis JPEG. Le panneau du serveur et les statistiques du lecteur indiquent le codec actif.
- **Qualité** — Réglez le débit cible entre 10 et 250 Mbps pour H.264, HEVC et AV1. Essayez **Paramètres du casque → Lisser les dégradés** sur un ciel ou une scène sombre. Ce filtre fonctionne aussi en JPEG, avec son propre réglage **Qualité JPEG (%)**.
- **Shinecon SC-G06** — Sur le PC, choisissez **Lentilles et suivi → Profil du casque → Shinecon SC-G06**. Le profil utilise le QR code optique du fabricant. Sur le téléphone, indiquez la diagonale physique de l’écran dans **Paramètres du casque**. La valeur par défaut de 6,67 pouces correspond au POCO X6 Pro. [Profil Shinecon](https://www.shinecon.com/news/vr-shinecon-qr-codes-g10-g04-g05-g06-g07-serie-85032053.html)
- **Optique** — Réglez le profil optique, l’écart pupillaire, l’échelle et l’aberration chromatique sur le PC. Sur le téléphone, changez de méthode de suivi, désactivez la correction optique ou faites pivoter l’image.
- **Netteté** — Réglez **Netteté** dans **Vidéo et capture** sous Windows. Sur le téléphone, touchez l’image puis **Netteté** pour choisir une valeur locale ou **Réglage du PC**. Le panneau indique les dimensions du rendu en pixels. Le préréglage **2712 × 1220 (POCO X6 Pro)** correspond à l’écran de ce téléphone.
- **Commandes** — Touchez deux fois ou appuyez sur `Ctrl + Alt + R` pour recentrer. `Ctrl + Alt + M` active ou désactive la souris gyroscopique hors VR. Dans SteamVR, connectez AuraVR 2K pour suivre la position avec la caméra et l’IMU Android.
- **Son** — Activez le son du PC pour transmettre la sortie Windows par défaut. Touchez **Entrer en VR** pour lancer la lecture.

<a name="gestures"></a>

## Manettes par caméra dans SteamVR

1. Sur le PC, cochez **Autoriser les manettes par caméra** dans **SteamVR et journal** et lancez SteamVR depuis AuraVR.
2. Dans le lecteur connecté, touchez l’écran puis **Mains**. Activez la caméra arrière et autorisez l’accès. Utilisez un lien HTTPS de confiance ou le tunnel USB ADB.
3. Dégagez la caméra et gardez les mains bien éclairées dans son champ. Si les côtés sont inversés, choisissez **Inverser les mains gauche et droite** sur le téléphone.
4. Ouvrez **Manettes par caméra** sur le téléphone pour voir quelles mains sont visibles et quels boutons elles actionnent quand vous pliez ou dépliez les doigts.
5. **Auto (grand-angle si disponible)** démarre avec la caméra arrière standard puis utilise l’ultra grand-angle si le navigateur le reconnaît ou autorise un zoom optique inférieur à 1×. Le lecteur indique l’objectif actif. Vous pouvez aussi choisir **Caméra arrière standard uniquement** ou un objectif numéroté. Sur le POCO X6 Pro, le champ diagonal par défaut du grand-angle est de 120°. [Fiche technique du téléphone](https://www.mi.com/global/product/poco-x6-pro/specs/)

| Geste | Commande SteamVR |
| --- | --- |
| Joindre le pouce et l’index | Gâchette |
| Fermer le poing ou plier trois doigts avec la prise classique activée | Saisie |
| Joindre le pouce et le majeur | X / A |
| Joindre le pouce et l’annulaire | Y / B |
| Joindre le pouce et l’auriculaire, puis déplacer la main | Joystick |
| Plier l’index en maintenant le pouce et l’auriculaire joints | Clic du joystick |
| Former un V avec l’index et le majeur gauches pendant une demi-seconde | Menu du jeu |
| Former un V avec l’index et le majeur droits pendant une demi-seconde | Système (tableau de bord SteamVR) |
| Poser le pouce à la base de l’index | Contact du repose-pouce |

Les manettes sont indépendantes. Si une main disparaît, seuls ses boutons sont relâchés. Avec AuraVR 2K, les manettes peuvent utiliser les images de la caméra Android et la pose 6DoF au moment de la capture. La profondeur reste approximative. Si le jeu n’attribue pas les boutons, configurez les actions des manettes AuraVR dans SteamVR.

<a name="tracking"></a>

## Suivi de la tête en 6DoF

### Webcam du PC et gyroscope du téléphone (expérimental)

1. Sous Windows, sélectionnez **SteamVR en direct → SteamVR et journal → Suivi du corps par webcam**. Le panneau utilise Microsoft Edge WebView2 et un modèle MediaPipe Pose local. Vous pouvez le tester avant de démarrer le serveur.
2. Cliquez sur **Activer la caméra** et autorisez l’accès. Posez le portable à plat et immobilisez-le. Cadrez les épaules et les hanches pour qu’elles restent visibles quand vous vous accroupissez. Une seule personne doit apparaître.
3. Saisissez en centimètres la distance horizontale initiale entre la caméra et le torse et la longueur de l’épaule à la hanche du même côté. Les valeurs proposées sont des exemples. Arrêtez le suivi ARCore / OpenVINS sur Android s’il est actif. Cliquez sur **Centrer dans 5 s et utiliser dans SteamVR** et restez immobile face au portable jusqu’à l’affichage des valeurs XYZ.
4. Parcourez une distance connue sur chaque axe. X augmente vers votre droite, Y diminue quand vous vous accroupissez et Z diminue en approchant de la caméra. Tournez lentement sur place, y compris dos à la caméra. Si les valeurs varient trop ou si le suivi décroche, vérifiez le cadrage, l’éclairage et les mesures.
5. Laissez le panneau ouvert, connectez le casque et recentrez face au portable en touchant deux fois l’écran ou avec `Ctrl + Alt + R`. Pour revenir à ARCore / OpenVINS, cliquez sur **Arrêter** puis relancez le suivi sur Android. Les fichiers d’étalonnage sont indépendants de la webcam.

Le téléphone mesure la rotation. La webcam estime les déplacements à partir du milieu des épaules et de la taille apparente du torse. Se mettre de profil, se pencher ou cacher ses hanches peut fausser la profondeur ou interrompre le suivi. Si le torse disparaît, AuraVR conserve la dernière position et le gyroscope reste actif. Le panneau signale la perte et le suivi reprend progressivement. Les images restent sur le PC.

#### Bras et jambes dans SteamVR

Laissez **Bras et jambes dans SteamVR** activé. Reculez pour que les pieds et les mains levées soient visibles. L’aperçu montre votre côté gauche en vert et le droit en violet. Testez chaque membre séparément avant de mettre le casque.

Le PC mémorise la caméra, les deux mesures et le réglage des membres. Revérifiez la distance si vous changez de place et recentrez à chaque session.

Quand le casque est connecté, AuraVR expose sept capteurs corporels.

- **Taille** — `AURAVR-waist`
- **Coudes** — `left_elbow` / `right_elbow`
- **Genoux** — `left_knee` / `right_knee`
- **Pieds** — `left_foot` / `right_foot`

Avec **Mains**, le téléphone contrôle la profondeur, la rotation et les gestes de chaque main détectée. **Gauche** et **Droite** indiquent la source de chaque manette. Si une main disparaît, ses boutons sont relâchés. Après plusieurs images sans détection, la webcam peut déplacer cette manette jusqu’à ce que le téléphone retrouve la main. L’autre reste indépendante.

Activez **Mains via le téléphone uniquement** pour empêcher ce relais tout en conservant le suivi du corps par webcam. Si le téléphone perd une main, sa manette cesse d’être suivie après un court délai. Le PC mémorise ce choix.

Relancez SteamVR après la mise à jour du pilote Windows. Si le jeu prend en charge le suivi du corps entier (FBT), activez-le, étalonnez l’avatar et attribuez les identifiants ci-dessus si nécessaire. Le jeu choisit les parties animées. Une seule caméra ne peut qu’estimer la profondeur et l’orientation des membres.

### ARCore & OpenVINS sous Android

**[ARCore](https://developers.google.com/ar/devices)** · Utilisez la caméra du téléphone sans webcam ni fichiers de calibrage. Suivi 6DoF → ARCore → Tester le suivi sur ce téléphone

**OpenVINS** · AuraVR 2K combine avec OpenVINS une caméra arrière, l’accéléromètre et le gyroscope. Scannez le QR code de connexion dans l’application pour jouer en Wi-Fi. Le 6DoF exige un étalonnage caméra–IMU valide pour ce téléphone et ces réglages de capture. Mesurez et enregistrez séparément le décalage entre la caméra et les yeux, téléphone dans le casque. [Installation, étalonnage et tests](../../docs/seguimiento-6dof.md)

Sous Windows, **Suivi de position (6DoF)** dans **SteamVR et journal** contrôle ARCore / OpenVINS pendant la session. Sous Android, **Ouvrir la vue VR** affiche le jeu dans l’application avec ou sans 6DoF. Chrome reste disponible.

La capture stéréo à deux caméras est à l’étude pour une future version. [Rapport Camera2 du POCO X6 Pro](../../docs/estereo-poco-x6-pro.md)

<a name="build"></a>

## Compilation

Utilisez Windows x64, le SDK .NET 10 et Zig. Le script utilise Zig dans `.buildtools` si disponible.

```powershell
.\build.ps1
```

La compilation produit `dist\AuraVR`. Installez les environnements d’exécution **.NET 10 Desktop** et **ASP.NET Core 10** sous Windows x64 pour lancer le serveur.

<a name="license"></a>

## Licence

Le code propre à AuraVR est sous licence [GNU GPLv3](../../LICENSE) (`GPL-3.0-only`). Vous pouvez l’utiliser, l’étudier, le modifier et le partager. Si vous distribuez une compilation, conservez les avis et fournissez le code source correspondant selon les conditions de la GPLv3.

[Avis de tiers et autorisation WebView2](../../THIRD-PARTY-NOTICES.md) · [Compilation pour Android](../../android/README.md)

[![GPLv3](https://img.shields.io/badge/GNU-GPLv3-366499)](../../LICENSE)

---

<div align="center">

🌐 [English](../../README.md) · [Español](es.md) · **Français** · [Italiano](it.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md)<br>
[Polski](pl.md) · [Русский](ru.md) · [日本語](ja.md) · [한국어](ko.md) · [简体中文](zh-Hans.md) · [繁體中文](zh-Hant.md)

</div>
