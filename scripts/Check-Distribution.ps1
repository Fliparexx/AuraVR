param([Parameter(Mandatory)][string]$OutputPath)
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath $OutputPath).Path
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $python = git config --local --get auravr.python
    if (!$python) {
        Write-Warning 'Privacy check not configured. Run scripts/check_privacy.py package before publishing.'
        return
    }
    & $python scripts/check_privacy.py package $path
    if ($LASTEXITCODE) { throw 'AuraVR privacy check failed. Do not distribute this build.' }
} finally {
    Pop-Location
}
