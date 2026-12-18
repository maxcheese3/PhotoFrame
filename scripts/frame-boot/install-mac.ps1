# Installs the Wi-Fi MAC pin on the frame over USB ADB, so DHCP stops handing out a new IP
# on every boot. Run from the repo root: .\scripts\frame-boot\install-mac.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$adb = Join-Path $root 'tools\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) { $adb = 'adb' }
$here = $PSScriptRoot

$serial = $env:ANDROID_SERIAL
if (-not $serial) {
  $match = (& $adb devices) | Select-String -Pattern '^\S+\s+device' |
    Where-Object { $_.Line -notmatch ':\d+\s+device' } | Select-Object -First 1
  if (-not $match) { throw 'No USB ADB device found. Connect the frame over USB first.' }
  $serial = ($match.Line -split '\s+')[0]
}

function Adb { & $adb -s $serial @args }

Adb shell 'mkdir -p /data/local/tmp/frame-boot'
Adb push (Join-Path $here 'wpa_supplicant-wrapper.sh') /data/local/tmp/frame-boot/wpa_supplicant-wrapper.sh | Out-Null
Adb push (Join-Path $here 'frame-boot.conf') /data/local/tmp/frame-boot/frame-boot.conf | Out-Null
Adb push (Join-Path $here 'install-mac.sh') /data/local/tmp/frame-boot/install-mac.sh | Out-Null

$output = Adb shell 'mount -o remount,rw /system; sh /data/local/tmp/frame-boot/install-mac.sh; mount -o remount,ro /system || true'
$output | ForEach-Object { $_ }
if ($LASTEXITCODE -ne 0) { throw 'Install failed' }

Write-Host 'Done. Reboot the frame, then check:'
Write-Host "  adb -s $serial shell cat /sys/class/net/wlan0/address"
