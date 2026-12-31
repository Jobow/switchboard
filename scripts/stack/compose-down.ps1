# Stop the Compose stack (API, web, MariaDB). Host Ollama is untouched.
$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root
$composeArgs = @("-f", (Join-Path $Root "deploy\compose.yaml"))
$envFile = Join-Path $Root ".env"
if (Test-Path $envFile) {
  $composeArgs = @("--env-file", $envFile) + $composeArgs
}
docker compose @composeArgs down @args
