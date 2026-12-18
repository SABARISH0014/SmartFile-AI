param(
  [string]$Version = "1.0.0",
  [string]$OutputDir = "release",
  [string]$CertificateThumbprint = ""
)

$ErrorActionPreference = "Stop"

$arm64Msix = Join-Path $OutputDir "SmartFileAI-$Version-arm64.msix"
$x64Msix = Join-Path $OutputDir "SmartFileAI-$Version-x64.msix"
$bundleDir = Join-Path $OutputDir "msix-bundle-staging"
$bundleOut = Join-Path $OutputDir "SmartFileAI-$Version.msixbundle"

if (-not (Test-Path $arm64Msix)) {
  throw "Missing ARM64 MSIX package at $arm64Msix. Run 'npm run dist:msix:arm64' on Windows first."
}
if (-not (Test-Path $x64Msix)) {
  throw "Missing x64 MSIX package at $x64Msix. Run 'npm run dist:msix:x64' on Windows first."
}

$makeAppx = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter "makeappx.exe" -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match "\\arm64\\|\\x64\\" } |
  Select-Object -First 1

if (-not $makeAppx) {
  throw "Windows 10/11 SDK MakeAppx.exe not found. Install Windows SDK App Certification & Packaging tools."
}

if (Test-Path $bundleDir) {
  Remove-Item -Recurse -Force $bundleDir
}
New-Item -ItemType Directory -Path $bundleDir | Out-Null

Copy-Item $arm64Msix (Join-Path $bundleDir (Split-Path $arm64Msix -Leaf))
Copy-Item $x64Msix (Join-Path $bundleDir (Split-Path $x64Msix -Leaf))

& $makeAppx.FullName bundle /d $bundleDir /p $bundleOut /o
if ($LASTEXITCODE -ne 0) {
  throw "MakeAppx bundle creation failed with exit code $LASTEXITCODE"
}

Write-Host "Created multi-architecture MSIX bundle: $bundleOut"

if ($CertificateThumbprint -ne "") {
  $signTool = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Windows Kits\10\bin" -Recurse -Filter "signtool.exe" -ErrorAction SilentlyContinue |
    Select-Object -First 1
  if (-not $signTool) {
    throw "SignTool.exe not found in Windows SDK."
  }
  & $signTool.FullName sign /fd SHA256 /sha1 $CertificateThumbprint /tr http://timestamp.digicert.com /td SHA256 $bundleOut
  if ($LASTEXITCODE -ne 0) {
    throw "SignTool signing failed with exit code $LASTEXITCODE"
  }
  Write-Host "Signed MSIX bundle with certificate $CertificateThumbprint"
}
