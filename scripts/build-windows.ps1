param(
    [switch]$DebugBuild
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BuildTools = "D:\code\BuildTools"

$env:CARGO_HOME = "$BuildTools\cargo"
$env:RUSTUP_HOME = "$BuildTools\rustup"
$env:PATH = "$BuildTools\cargo\bin;$BuildTools\git\cmd;$BuildTools\gh\bin;$env:PATH"

$KeyPath = Join-Path $ProjectRoot ".tauri\aoi-memos.key"
if (Test-Path $KeyPath) {
    $env:TAURI_SIGNING_PRIVATE_KEY = (Get-Content $KeyPath -Raw).Trim()
    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
    Write-Host "[Aoi Memos] Loaded updater signing key from .tauri\aoi-memos.key" -ForegroundColor Green
} else {
    Write-Warning "Updater signing key not found at $KeyPath. Updater .sig artifacts will not be signed."
}

$BuildCmd = if ($DebugBuild) { "pnpm tauri build --debug" } else { "pnpm tauri build" }
$FullCmd = "call `"$BuildTools\VC\Auxiliary\Build\vcvars64.bat`" && cd /d `"$ProjectRoot`" && $BuildCmd"

Write-Host "[Aoi Memos] Building Windows package with BuildTools..." -ForegroundColor Cyan
cmd /c $FullCmd
if ($LASTEXITCODE -ne 0) {
    throw "Build failed with exit code $LASTEXITCODE"
}

Write-Host "[Aoi Memos] Build completed! Output:" -ForegroundColor Green
Get-ChildItem "$ProjectRoot\src-tauri\target\release\bundle\nsis" -ErrorAction SilentlyContinue |
    Select-Object Name, Length, FullName
