# Verify the host Ollama install used by this repo.
# Passes when `ollama --version` works and port 11434 answers.

$ErrorActionPreference = "Stop"

$ollamaDir = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
if (Test-Path (Join-Path $ollamaDir "ollama.exe")) {
    $env:PATH = "$ollamaDir;" + $env:PATH
}

Write-Host "===== ollama --version ====="
ollama --version

Write-Host "===== OLLAMA_NUM_PARALLEL ====="
$userParallel = [System.Environment]::GetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "User")
Write-Host ("User=" + $(if ($userParallel) { $userParallel } else { "(unset)" }))
Write-Host ("Process=" + $(if ($env:OLLAMA_NUM_PARALLEL) { $env:OLLAMA_NUM_PARALLEL } else { "(unset)" }))

Write-Host "===== ollama ps ====="
ollama ps

Write-Host "===== http://127.0.0.1:11434 ====="
$body = Invoke-RestMethod -Uri "http://127.0.0.1:11434" -TimeoutSec 8
Write-Host $body
