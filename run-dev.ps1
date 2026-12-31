$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  $localNode = Join-Path $env:LOCALAPPDATA 'Programs\nodejs'
  if (Test-Path (Join-Path $localNode 'node.exe')) {
    $env:PATH = "$localNode;$env:PATH"
  }
}
Set-Location $PSScriptRoot
Write-Host "Starting GeoPath (Next.js + WebSocket Server) on http://localhost:3000 ..." -ForegroundColor Cyan
npm.cmd run dev
