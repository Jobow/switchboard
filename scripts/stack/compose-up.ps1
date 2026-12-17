# Build and start API + web + MariaDB. Ollama remains on the host.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root

if (-not (Test-Path (Join-Path $Root ".env"))) {
  Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
  Write-Host "Created .env from .env.example — set SWITCHBOARD_API_TOKENS and DB passwords."
}

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data\audit"), (Join-Path $Root "data\runs") | Out-Null

docker compose -f deploy/compose.yaml up --build @args
