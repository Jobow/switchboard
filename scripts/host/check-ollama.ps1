# Verify the host Ollama install used by this repo.
# Passes when `ollama --version` works and port 11434 answers.

$ErrorActionPreference = "Stop"

$ollamaDir = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
if (Test-Path (Join-Path $ollamaDir "ollama.exe")) {
    $env:PATH = "$ollamaDir;" + $env:PATH
}

Write-Host "===== ollama --version ====="
ollama --version

Write-Host "===== http://127.0.0.1:11434 ====="
$body = Invoke-RestMethod -Uri "http://127.0.0.1:11434" -TimeoutSec 8
Write-Host $body
