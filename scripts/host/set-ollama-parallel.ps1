# Persist Ollama parallel slots and restart the host Ollama app so the
# setting takes effect. Switchboard local slots must match this number.
# After changing it, restart Compose so Admin Host can read the new count.

param(
    [int]$Parallel = 4
)

$ErrorActionPreference = "Stop"

if ($Parallel -lt 1) {
    throw "Parallel must be at least 1."
}

$ollamaDir = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
if (Test-Path (Join-Path $ollamaDir "ollama.exe")) {
    $env:PATH = "$ollamaDir;" + $env:PATH
}

[System.Environment]::SetEnvironmentVariable("OLLAMA_KEEP_ALIVE", "-1", "User")
[System.Environment]::SetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "$Parallel", "User")
$env:OLLAMA_KEEP_ALIVE = "-1"
$env:OLLAMA_NUM_PARALLEL = "$Parallel"

Write-Host "===== OLLAMA_NUM_PARALLEL=$Parallel (User) ====="
Write-Host "===== OLLAMA_KEEP_ALIVE=-1 (User) ====="

$old = @(Get-Process | Where-Object { $_.ProcessName -match "^ollama" })
$old | Stop-Process -Force
$stopDeadline = (Get-Date).AddSeconds(15)
do {
    $still = @(Get-Process | Where-Object { $_.ProcessName -match "^ollama" })
    if ($still.Count -eq 0) { break }
    Start-Sleep -Milliseconds 300
} while ((Get-Date) -lt $stopDeadline)
if (@(Get-Process | Where-Object { $_.ProcessName -match "^ollama" }).Count -gt 0) {
    throw "Ollama processes did not exit before restart."
}

$app = Join-Path $ollamaDir "ollama app.exe"
if (Test-Path $app) {
    Start-Process -FilePath $app
} else {
    Start-Process -FilePath (Join-Path $ollamaDir "ollama.exe") -ArgumentList "serve"
}

$deadline = (Get-Date).AddSeconds(45)
do {
    try {
        $null = Invoke-RestMethod -Uri "http://127.0.0.1:11434" -TimeoutSec 3
        Write-Host "Ollama is answering on port 11434."
        ollama ps
        exit 0
    } catch {
        Start-Sleep -Seconds 1
    }
} while ((Get-Date) -lt $deadline)

Write-Error "Ollama did not answer on port 11434 after restart."
exit 1
