# Runs the Cloudflare tunnel using the token from .env.
# Usage: .\scripts\start-tunnel.ps1
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'

$token = $null
if (Test-Path -LiteralPath $envFile) {
  foreach ($line in Get-Content -LiteralPath $envFile) {
    if ($line -match '^\s*CLOUDFLARE_TUNNEL_TOKEN\s*=\s*(.+?)\s*$' -and $Matches[1]) {
      $token = $Matches[1].Trim('"', "'")
    }
  }
}

if (-not $token) {
  Write-Error 'CLOUDFLARE_TUNNEL_TOKEN is not set in .env'
  exit 1
}

$env:TUNNEL_TOKEN = $token
$env:TUNNEL_LOGFILE = Join-Path $root 'data\tunnel.log'
cloudflared tunnel run
