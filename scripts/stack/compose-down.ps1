# Stop the Compose stack (API, web, MariaDB). Host Ollama is untouched.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root
docker compose -f deploy/compose.yaml down @args
