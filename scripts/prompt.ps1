# Route one prompt through the local hybridllm venv (no Cursor/MCP).
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$PromptArgs
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$hlm = Join-Path $root ".venv\Scripts\hlm.exe"
if (-not (Test-Path $hlm)) {
    $hlm = Join-Path $root ".venv\Scripts\hybridllm.exe"
}
if (-not (Test-Path $hlm)) {
    Write-Error "hybridllm/hlm not found under .venv. Run: uv pip install -e ."
    exit 1
}

& $hlm @PromptArgs
exit $LASTEXITCODE
