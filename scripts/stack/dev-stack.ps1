# Start FastAPI (:8080) and Next.js UI (:3000) for team use on this host.
# Ollama stays on the host (not Docker).
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root

$Python = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) {
  Write-Error "Missing .venv. Run: uv venv .venv --python 3.13 && uv pip install -e `".[dev]`""
}

$EnvFile = Join-Path $Root ".env"
if (-not (Test-Path $EnvFile)) {
  Copy-Item (Join-Path $Root ".env.example") $EnvFile
  Write-Host "Created .env from .env.example — set SWITCHBOARD_API_TOKENS before sharing with the team."
}

$ApiJob = Start-Job -ScriptBlock {
  param($RootPath, $PythonPath)
  Set-Location $RootPath
  & $PythonPath -m switchboard serve
} -ArgumentList $Root, $Python

Write-Host "API starting on http://0.0.0.0:8080 (job $($ApiJob.Id))"
Start-Sleep -Seconds 2

Push-Location (Join-Path $Root "apps\web")
try {
  if (-not (Test-Path "node_modules")) {
    npm install
  }
  npm run dev -- --hostname 0.0.0.0 --port 3000
}
finally {
  Pop-Location
  Stop-Job $ApiJob -ErrorAction SilentlyContinue
  Remove-Job $ApiJob -Force -ErrorAction SilentlyContinue
}
