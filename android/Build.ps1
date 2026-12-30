param([string]$SourceRoot)
$ErrorActionPreference = 'Stop'
$mobilePin = 'f0c465695c67c0eac786f4edf83a68109a6a58a9'
$openVinsPin = '6b4abfd2c9be2cdfbaf329efcb8d8cb219c6955f'
if (!$SourceRoot) { $SourceRoot = Join-Path (Split-Path $PSScriptRoot -Parent) 'build/open-vins-mobile' }
$SourceRoot = [IO.Path]::GetFullPath($SourceRoot)
if (!(Test-Path -LiteralPath (Join-Path $SourceRoot '.git'))) {
    git clone --no-checkout https://github.com/goldbattle/open_vins_mobile.git $SourceRoot
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo descargar OpenVINS Mobile.' }
    git -C $SourceRoot checkout --detach $mobilePin
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo obtener la revisión fijada de OpenVINS Mobile.' }
}
$mobileHead = git -C $SourceRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $mobileHead -ne $mobilePin) { throw "El directorio de OpenVINS Mobile debe estar en $mobilePin." }
git -C $SourceRoot submodule update --init --recursive
if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar el submódulo OpenVINS.' }
$openVins = Join-Path $SourceRoot 'app/src/main/cpp/open_vins'
$openVinsHead = git -C $openVins rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $openVinsHead -ne $openVinsPin) { throw "El motor OpenVINS debe estar en $openVinsPin." }
$env:AURAVR_OPENVINS_MOBILE_PATH = $SourceRoot
& (Join-Path $PSScriptRoot '../scripts/Prepare-HandModel.ps1')
& (Join-Path $SourceRoot 'gradlew.bat') -p $PSScriptRoot ':app:assembleDebug' '--max-workers=2'
if ($LASTEXITCODE -ne 0) { throw 'No se pudo compilar la aplicación Android.' }
& (Join-Path $PSScriptRoot '../scripts/Check-Distribution.ps1') -OutputPath (Join-Path $PSScriptRoot 'app/build/outputs/apk/debug/app-debug.apk')
