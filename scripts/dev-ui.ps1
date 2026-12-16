# Start the Next.js chat UI (API must already be running on :8080).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$web = Join-Path $root "web"

if (-not (Test-Path (Join-Path $web "package.json"))) {
    Write-Error "web/package.json not found."
    exit 1
}

Set-Location $web
if (-not (Test-Path "node_modules")) {
    npm install
}

Write-Host "UI: http://127.0.0.1:3000"
Write-Host "API must be running: .\.venv\Scripts\hybridllm.exe serve"
npm run dev
