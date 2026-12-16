# Start FastAPI (:8080) and Next.js UI (:3000) for team LAN use.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$Python = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $Python)) {
  Write-Error "Missing .venv. Run: uv venv .venv --python 3.13 && uv pip install -e `".[dev]`""
}

$EnvFile = Join-Path $Root ".env"
if (-not (Test-Path $EnvFile)) {
  Copy-Item (Join-Path $Root ".env.example") $EnvFile
  Write-Host "Created .env from .env.example — set HYBRID_API_TOKENS before sharing on the LAN."
}

$ApiJob = Start-Job -ScriptBlock {
  param($RootPath, $PythonPath)
  Set-Location $RootPath
  & $PythonPath -m hybridllm serve
} -ArgumentList $Root, $Python

Write-Host "API starting on http://0.0.0.0:8080 (job $($ApiJob.Id))"
Start-Sleep -Seconds 2

Push-Location (Join-Path $Root "web")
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
