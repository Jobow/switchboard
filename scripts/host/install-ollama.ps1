# Install Ollama on Windows using the official installer from
# https://ollama.com/download/windows
# Done when `ollama --version` works and http://127.0.0.1:11434 answers.

$ErrorActionPreference = "Stop"

Write-Host "Installing Ollama from https://ollama.com/install.ps1"
irm https://ollama.com/install.ps1 | iex

$ollamaDir = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
$env:PATH = "$ollamaDir;" + [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")

# Avoid the default 5-minute idle unload on the next Ollama start.
[System.Environment]::SetEnvironmentVariable("OLLAMA_KEEP_ALIVE", "-1", "User")
$env:OLLAMA_KEEP_ALIVE = "-1"
Write-Host "===== OLLAMA_KEEP_ALIVE=-1 (User) ====="
# This 4 GB host measured four safe parallel 1.5B chats. Keep Switchboard
# local_inflight equal to this number.
[System.Environment]::SetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "4", "User")
$env:OLLAMA_NUM_PARALLEL = "4"
Write-Host "===== OLLAMA_NUM_PARALLEL=4 (User) ====="
& (Join-Path $PSScriptRoot "set-ollama-parallel.ps1") -Parallel 4

Write-Host "===== ollama --version ====="
ollama --version

Write-Host "===== http://127.0.0.1:11434 ====="
$deadline = (Get-Date).AddSeconds(60)
do {
    try {
        $body = Invoke-RestMethod -Uri "http://127.0.0.1:11434" -TimeoutSec 5
        Write-Host $body
        Write-Host "Ollama is answering on port 11434."
        exit 0
    } catch {
        Start-Sleep -Seconds 2
    }
} while ((Get-Date) -lt $deadline)

Write-Error "Ollama installed, but port 11434 did not answer within 60 seconds."
exit 1
