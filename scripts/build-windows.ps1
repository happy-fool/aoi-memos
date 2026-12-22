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

# Assemble Portable ZIP bundle (standalone exe + portable.flag + instructions)
if (-not $DebugBuild) {
    $TauriConf = Get-Content (Join-Path $ProjectRoot "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
    $Version = $TauriConf.version
    $ReleaseDir = Join-Path $ProjectRoot "src-tauri\target\release"
    $ExePath = Join-Path $ReleaseDir "aoi-memos.exe"
    $PortableRoot = Join-Path $ReleaseDir "bundle\portable"
    $StagingDir = Join-Path $PortableRoot "_staging_${Version}"
    $ZipPath = Join-Path $PortableRoot "Aoi Memos_${Version}_x64-portable.zip"

    if (Test-Path $StagingDir) { Remove-Item -Recurse -Force $StagingDir }
    if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
    New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null

    Copy-Item -LiteralPath $ExePath -Destination (Join-Path $StagingDir "aoi-memos.exe")
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText(
        (Join-Path $StagingDir "portable.flag"),
        "Portable mode enabled. Keep this file beside aoi-memos.exe to store all data in .\data\`n",
        $Utf8NoBom
    )

    $PortableReadme = @"
Aoi Memos v$Version 便携版 (Portable)
====================================

1. 双击运行 aoi-memos.exe 即可免安装使用。
2. 同目录下的 portable.flag 文件会开启便携模式：
   - 所有账号配置、本地笔记数据均保存在本目录的 .\data\aoi-memos-store.json
   - WebView2 缓存也保存在本目录的 .\data\webview2\，不会在系统 C 盘残留数据
   - 可将整个文件夹复制到 U 盘或任意目录随身携带。
3. 支持在「设置与更新」中一键在线升级便携版：程序会自动下载新版便携包、替换主程序并重启，.\data\ 中的数据完整保留。
"@
    [System.IO.File]::WriteAllText(
        (Join-Path $StagingDir "使用说明-便携版.txt"),
        $PortableReadme,
        $Utf8NoBom
    )

    Compress-Archive -Path "$StagingDir\*" -DestinationPath $ZipPath -CompressionLevel Optimal
    Remove-Item -Recurse -Force $StagingDir
    Write-Host "[Aoi Memos] Portable bundle created: $ZipPath" -ForegroundColor Green
}

Write-Host "[Aoi Memos] Build completed! Outputs:" -ForegroundColor Green
Get-ChildItem "$ProjectRoot\src-tauri\target\release\bundle\nsis" -ErrorAction SilentlyContinue |
    Select-Object Name, Length, FullName
Get-ChildItem "$ProjectRoot\src-tauri\target\release\bundle\portable" -Filter "*.zip" -ErrorAction SilentlyContinue |
    Select-Object Name, Length, FullName
