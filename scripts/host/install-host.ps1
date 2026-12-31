# Host toolchain: Python 3.13, uv, Git, NVIDIA PATH, Ollama model pull/register.
# Ollama stays on the Windows host (never Docker). API/UI may run via Compose.

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $Root

Write-Host "===== Python 3.13 ====="
winget install -e --id Python.Python.3.13 --accept-package-agreements --accept-source-agreements

Write-Host "===== uv ====="
winget install --id astral-sh.uv -e --accept-package-agreements --accept-source-agreements

Write-Host "===== Git ====="
winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements

$env:PATH = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")

Write-Host "===== versions ====="
python --version
uv --version
git --version

$nvsmiDir = "C:\Program Files\NVIDIA Corporation\NVSMI"
if ((Test-Path (Join-Path $nvsmiDir "nvidia-smi.exe")) -and -not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
    $userPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
    if ($userPath -notlike "*NVIDIA Corporation\NVSMI*") {
        [System.Environment]::SetEnvironmentVariable("Path", ($userPath.TrimEnd(";") + ";" + $nvsmiDir), "User")
    }
    $env:PATH = "$env:PATH;$nvsmiDir"
}

Write-Host "===== nvidia-smi ====="
nvidia-smi

$ollamaDir = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
if (Test-Path (Join-Path $ollamaDir "ollama.exe")) {
    $env:PATH = "$ollamaDir;" + $env:PATH
}

# Default Ollama unload is 5m; keep models loaded until explicit unload.
[System.Environment]::SetEnvironmentVariable("OLLAMA_KEEP_ALIVE", "-1", "User")
$env:OLLAMA_KEEP_ALIVE = "-1"
Write-Host "===== OLLAMA_KEEP_ALIVE=-1 (User) ====="
[System.Environment]::SetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "4", "User")
$env:OLLAMA_NUM_PARALLEL = "4"
Write-Host "===== OLLAMA_NUM_PARALLEL=4 (User) ====="
if (Get-Command ollama -ErrorAction SilentlyContinue) {
    & (Join-Path $PSScriptRoot "set-ollama-parallel.ps1") -Parallel 4
}

# Pull base weights from Modelfile FROM (configured [ollama].model is often a local alias).
$baseModel = "qwen2.5:1.5b"
$modelfilePath = Join-Path $Root "models\Modelfile"
if (Test-Path $modelfilePath) {
    $modelfile = Get-Content -Raw $modelfilePath
    if ($modelfile -match '(?m)^FROM\s+(\S+)') {
        $baseModel = $Matches[1].Trim('"')
    }
}

Write-Host "===== ollama pull $baseModel ====="
ollama pull $baseModel
Write-Host "===== register configured local model ====="
& (Join-Path $Root ".venv\Scripts\switchboard.exe") models register
Write-Host "===== ollama list ====="
ollama list
