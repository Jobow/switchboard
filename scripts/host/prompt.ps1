# Route one prompt through the local switchboard venv (no Cursor/MCP).
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$PromptArgs
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$sb = Join-Path $root ".venv\Scripts\sb.exe"
if (-not (Test-Path $sb)) {
    $sb = Join-Path $root ".venv\Scripts\switchboard.exe"
}
if (-not (Test-Path $sb)) {
    Write-Error "switchboard/sb not found under .venv. Run: uv pip install -e ."
    exit 1
}

& $sb @PromptArgs
exit $LASTEXITCODE
