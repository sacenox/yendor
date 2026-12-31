param(
    [string]$OutDir = "build"
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$OutExe = Join-Path $OutDir "yendor.exe"
Write-Output "Building yendor_native.main -> $OutExe"
& blood build yendor_native.main --release -o $OutExe
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
