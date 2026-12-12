$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cache = Join-Path $root 'build/hand-assets'
$dest = Join-Path $root 'src/AuraVR.Server/wwwroot/hand-model'
New-Item -ItemType Directory -Force -Path $cache,$dest | Out-Null

function Get-VerifiedAsset($url, $name, $hash) {
    $path = Join-Path $cache $name
    if (!(Test-Path -LiteralPath $path) -or (Get-FileHash -LiteralPath $path).Hash -ne $hash) {
        Invoke-WebRequest -Uri $url -OutFile $path
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne $hash) {
        throw "La suma de verificación de $name no coincide."
    }
    return $path
}

$packageUrl = 'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.32.tgz'
$modelUrl = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
$archive = Get-VerifiedAsset $packageUrl 'tasks-vision.tgz' 'B362A2B56AAFCCE7857047C25DC8FD69612FD8E75018E264717D24290E7815C1'
$model = Get-VerifiedAsset $modelUrl 'hand_landmarker.task' 'FBC2A30080C3C557093B5DDFC334698132EB341044CCEE322CCF8BCF3607CDE1'

& tar.exe -xzf $archive -C $dest --strip-components 1 package/vision_bundle.mjs package/wasm
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron extraer los archivos de MediaPipe.' }
Copy-Item -LiteralPath $model -Destination (Join-Path $dest 'hand_landmarker.task') -Force

$poseUrl = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
$pose = Get-VerifiedAsset $poseUrl 'pose_landmarker_lite.task' '59929E1D1EE95287735DDD833B19CF4AC46D29BC7AFDDBBF6753C459690D574A'
Copy-Item -LiteralPath $pose -Destination (Join-Path $dest 'pose_landmarker_lite.task') -Force
