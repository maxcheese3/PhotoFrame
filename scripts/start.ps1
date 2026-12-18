# Starts the PhotoFrame web server in a hidden window.
# Usage: .\scripts\start.ps1
$root = Split-Path -Parent $PSScriptRoot
Start-Process node -ArgumentList '--disable-warning=ExperimentalWarning', 'src/server.js' `
  -WorkingDirectory $root -WindowStyle Hidden
Write-Host "PhotoFrame server starting at http://localhost:8090"
