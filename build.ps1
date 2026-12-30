$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"
$env:ZIG_GLOBAL_CACHE_DIR = Join-Path $Root "build\zig-cache"
$Zig = Join-Path $Root ".buildtools\zig\ziglang\zig.exe"
if (-not (Test-Path $Zig)) { $Zig = "zig" }
$Dotnet = "C:\Program Files\dotnet\dotnet.exe"
if (-not (Test-Path $Dotnet)) { $Dotnet = "dotnet" }

Write-Host "=== 1. Compilando Driver SteamVR (driver_auravr.dll) ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "driver_package\auravr\bin\win64" | Out-Null
& $Zig c++ -target x86_64-windows-gnu -shared -O2 -std=c++17 `
    -I native/include native/driver/driver_auravr.cpp `
    -ld3d11 -ldxgi -luuid `
    -o driver_package/auravr/bin/win64/driver_auravr.dll
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación del controlador SteamVR." }

Write-Host "=== 2. Compilando motor DirectX 11 / H.264 / HEVC / AV1 (AuraVR.Native.dll) ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "build\native" | Out-Null
& $Zig c++ -target x86_64-windows-gnu -shared -O2 -std=c++17 `
    -I native/include native/encoder/auravr_native.cpp `
    -ld3d11 -ldxgi -lmfplat -lmf -lmfuuid -lole32 -loleaut32 -luuid -lgdi32 -luser32 -lwindowscodecs -lstrmiids `
    -o build/native/AuraVR.Native.dll
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación del motor de video." }

Write-Host "=== 3. Compilando AuraVR.Server (WPF + WebServer) ===" -ForegroundColor Cyan
& .\scripts\Prepare-HandModel.ps1
& $Dotnet build src/AuraVR.Server/AuraVR.Server.csproj -c Release
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación de AuraVR.Server." }

$OutDir = Join-Path $Root "dist\AuraVR"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item "src\AuraVR.Server\bin\Release\net10.0-windows\*" $OutDir -Recurse -Force
Copy-Item "build\native\AuraVR.Native.dll" $OutDir -Force
$DriverOut = Join-Path $OutDir "driver_package\auravr"
New-Item -ItemType Directory -Force -Path $DriverOut | Out-Null
Copy-Item "driver_package\auravr\*" $DriverOut -Recurse -Force
Copy-Item -LiteralPath "THIRD-PARTY-NOTICES.md" -Destination $OutDir -Force
Copy-Item -LiteralPath "LICENSE" -Destination $OutDir -Force
Copy-Item -LiteralPath "third_party" -Destination $OutDir -Recurse -Force

# Keep symbols left by a previous build outside the distributable folder.
$OldSymbols = Join-Path $OutDir "AuraVR.Server.pdb"
if (Test-Path -LiteralPath $OldSymbols) {
    Move-Item -LiteralPath $OldSymbols -Destination "build\AuraVR.Server.pdb" -Force
}
& "$Root\scripts\Check-Distribution.ps1" -OutputPath $OutDir

Write-Host "=== Listo en $OutDir ===" -ForegroundColor Green
