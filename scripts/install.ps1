# SPDX-License-Identifier: GPL-3.0-or-later
# One-line installer for DKG Sidekick on Windows 10/11 (x64):
#   irm https://raw.githubusercontent.com/OpenDKG/DKG-Sidekick/main/scripts/install.ps1 | iex

$ErrorActionPreference = 'Stop'
$Repo = 'OpenDKG/DKG-Sidekick'
$ApiUrl = "https://api.github.com/repos/$Repo/releases/latest"

Write-Host "[DKG Sidekick] Checking latest release from $Repo..." -ForegroundColor Cyan
$release = Invoke-RestMethod -Uri $ApiUrl -Headers @{ 'User-Agent' = 'dkg-sidekick-installer' }
$tag = $release.tag_name

$asset = $release.assets | Where-Object { $_.name -like '*-setup.exe' } | Select-Object -First 1
if (-not $asset) {
  $asset = $release.assets | Where-Object { $_.name -like '*.msi' } | Select-Object -First 1
}
if (-not $asset) {
  throw "No Windows installer asset found on release $tag. Download manually from https://github.com/$Repo/releases/latest"
}

$dest = Join-Path $env:TEMP $asset.name
Write-Host "[DKG Sidekick] Downloading $($asset.name) ($tag)..." -ForegroundColor Cyan
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dest -UseBasicParsing

Write-Host "[DKG Sidekick] Launching installer..." -ForegroundColor Green
Start-Process -FilePath $dest -Wait
Write-Host "[DKG Sidekick] Installed $tag successfully." -ForegroundColor Green
