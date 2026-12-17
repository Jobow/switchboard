# Start the Next.js chat UI (API must already be running on :8080).
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$web = Join-Path $root "apps\web"

if (-not (Test-Path (Join-Path $web "package.json"))) {
    Write-Error "apps/web/package.json not found."
    exit 1
}

Set-Location $web
if (-not (Test-Path "node_modules")) {
    npm install
}

Write-Host "UI: http://127.0.0.1:3000"
Write-Host "API must be running: .\.venv\Scripts\switchboard.exe serve"
npm run dev
