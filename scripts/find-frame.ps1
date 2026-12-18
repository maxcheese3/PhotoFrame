# Finds the frame's ADB port on the local network and connects to it.
# Usage: .\scripts\find-frame.ps1 [-Subnet 192.168.50] [-Port 5555]
param(
  [string]$Subnet = '192.168.50',
  [int]$Port = 5555
)
$root = Split-Path -Parent $PSScriptRoot
$adb = Join-Path $root 'tools\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) { $adb = 'adb' }

$clients = @{}
for ($i = 1; $i -le 254; $i++) {
  $ip = "$Subnet.$i"
  $c = New-Object System.Net.Sockets.TcpClient
  $clients[$ip] = $c
  try { $null = $c.BeginConnect($ip, $Port, $null, $null) } catch {}
}
Start-Sleep -Milliseconds 1200

$found = @()
foreach ($ip in $clients.Keys) {
  $c = $clients[$ip]
  try { if ($c.Connected) { $found += $ip } } catch {}
  $c.Close()
}

if ($found.Count -eq 0) {
  Write-Host "No ADB listener found on $Subnet.0/24 port $Port"
  exit 1
}

foreach ($ip in $found) {
  & $adb connect "${ip}:${Port}"
}
& $adb devices -l
