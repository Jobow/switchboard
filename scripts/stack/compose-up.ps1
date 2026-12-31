# Build and start API + web + MariaDB. Ollama remains on the host.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root

if (-not (Test-Path (Join-Path $Root ".env"))) {
  Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
  Write-Host "Created .env from .env.example — set SWITCHBOARD_API_TOKENS and DB passwords."
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data\audit"), (Join-Path $Root "data\runs") | Out-Null

# Docker Compose interpolates process env, not Windows User env.
$userParallel = [Environment]::GetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "User")
if (-not $env:OLLAMA_NUM_PARALLEL -and $userParallel) {
  $env:OLLAMA_NUM_PARALLEL = $userParallel
}
if (-not $env:SWITCHBOARD_OLLAMA_NUM_PARALLEL -and $env:OLLAMA_NUM_PARALLEL) {
  $env:SWITCHBOARD_OLLAMA_NUM_PARALLEL = $env:OLLAMA_NUM_PARALLEL
}

$composeArgs = @("-f", (Join-Path $Root "deploy\compose.yaml"))
$envFile = Join-Path $Root ".env"
if (Test-Path $envFile) {
  $composeArgs = @("--env-file", $envFile) + $composeArgs
}

docker compose @composeArgs up --build @args
