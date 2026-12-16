# Host toolchain for this repo: Python 3.13, uv, Git, NVIDIA PATH, default model.
# Ollama itself is installed by scripts/install-ollama.ps1.
# No Docker.

$ErrorActionPreference = "Stop"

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

$configPath = Join-Path $PSScriptRoot "..\config\hybrid.toml"
$model = "qwen2.5:3b"
if (Test-Path $configPath) {
    $toml = Get-Content -Raw $configPath
    if ($toml -match '(?m)^model\s*=\s*"([^"]+)"') {
        $model = $Matches[1]
    }
}

Write-Host "===== ollama pull $model ====="
ollama pull $model
Write-Host "===== ollama list ====="
ollama list
