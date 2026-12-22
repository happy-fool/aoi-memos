param(
    [string]$Notes = "Windows 客户端版本更新与体验优化"
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$BuildTools = "D:\code\BuildTools"
$env:PATH = "$BuildTools\git\cmd;$BuildTools\gh\bin;$env:PATH"

$TauriConf = Get-Content (Join-Path $ProjectRoot "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$Version = $TauriConf.version
$Tag = "v$Version"
$Repo = "happy-fool/aoi-memos"

Write-Host "[Release] Building Aoi Memos $Tag (NSIS + Portable)..." -ForegroundColor Cyan
& (Join-Path $PSScriptRoot "build-windows.ps1")

$NsisDir = Join-Path $ProjectRoot "src-tauri\target\release\bundle\nsis"
$PortableDir = Join-Path $ProjectRoot "src-tauri\target\release\bundle\portable"
$ExeFile = Get-ChildItem $NsisDir -Filter "*_${Version}_*-setup.exe" | Select-Object -First 1
$SigFile = Get-ChildItem $NsisDir -Filter "*_${Version}_*-setup.exe.sig" | Select-Object -First 1
$PortableZip = Get-ChildItem $PortableDir -Filter "*_${Version}_*-portable.zip" | Select-Object -First 1

if (-not $ExeFile -or -not $SigFile) {
    throw "Could not find signed NSIS installer (.exe and .exe.sig) in $NsisDir"
}

$AssetsToUpload = @($ExeFile.FullName, $SigFile.FullName)
if ($PortableZip) {
    $AssetsToUpload += $PortableZip.FullName
}

Write-Host "[Release] Creating/updating GitHub Release $Tag ..." -ForegroundColor Cyan
gh release view $Tag --repo $Repo *> $null
if ($LASTEXITCODE -eq 0) {
    gh release upload $Tag @AssetsToUpload --repo $Repo --clobber
} else {
    gh release create $Tag @AssetsToUpload `
        --repo $Repo `
        --title "Aoi Memos $Tag" `
        --notes $Notes
}

# Query GitHub's actual normalized download URL (GitHub replaces spaces with dots in asset names)
$ReleaseMeta = gh release view $Tag --repo $Repo --json assets | ConvertFrom-Json
$ExeAsset = $ReleaseMeta.assets | Where-Object { $_.name -like "*-setup.exe" } | Select-Object -First 1
if (-not $ExeAsset) {
    throw "Could not resolve uploaded setup.exe asset URL from GitHub Release"
}

$Signature = (Get-Content $SigFile.FullName -Raw).Trim()
$PubDate = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

$LatestObj = [ordered]@{
    version   = $Version
    notes     = $Notes
    pub_date  = $PubDate
    platforms = [ordered]@{
        "windows-x86_64" = [ordered]@{
            signature = $Signature
            url       = $ExeAsset.url
        }
    }
}

$LatestJsonPath = Join-Path $NsisDir "latest.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($LatestJsonPath, ($LatestObj | ConvertTo-Json -Depth 5), $Utf8NoBom)

gh release upload $Tag $LatestJsonPath --repo $Repo --clobber
Write-Host "[Release] Published https://github.com/$Repo/releases/tag/$Tag" -ForegroundColor Green
Write-Host "[Release] Updater manifest: https://github.com/$Repo/releases/latest/download/latest.json" -ForegroundColor Green
