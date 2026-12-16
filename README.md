# hybridllm

Host-only hybrid router for a Windows PC. Ollama serves the everyday local model. Unsloth lives in its own virtualenv for fine-tuning and experimental inference. The router stays Python in this repo. No Docker.

Open a new PowerShell after each installer so `PATH` updates. Run the commands below from the repo root.

## Layout

| Path | Role |
| --- | --- |
| `config/hybrid.toml` | Ollama URL, model, Unsloth URL, cloud model, route policy |
| `.env.example` | Copy to `.env`. Only secret: `HYBRID_CLOUD_API_KEY` |
| `scripts/install-ollama.ps1` | Official Windows Ollama install and port check |
| `scripts/check-ollama.ps1` | Re-run `ollama --version` and the port 11434 check |
| `scripts/install-host.ps1` | Python 3.13, uv, Git, NVIDIA check, pull the configured model |
| `models/Modelfile` | Template used when a model is registered with Ollama |
| `data/runs` | Experiment JSONL logs |
| `data/checkpoints` | Fine-tune checkpoints and GGUF exports |
| `data/datasets` | Training datasets |
| `.venv` | Router environment. No torch. |
| `.venv-unsloth` | Unsloth environment. Torch stays here. |

Ollama itself is a host install. Model weights stay in Ollama's cache.

## Two virtualenvs

| Environment | Python | Role |
| --- | --- | --- |
| `.venv` | `.\.venv\Scripts\python.exe` | Router CLI, config, doctor, once, batch, serve. Must import `hybridllm.router` without torch. |
| `.venv-unsloth` | `.\.venv-unsloth\Scripts\python.exe` | Unsloth, torch, serve on port 8008, GGUF export. |

Keep the two environments separate. Install the router first. Install Unsloth only in `.venv-unsloth`.

## Install Ollama

Official Windows install from [https://ollama.com/download/windows](https://ollama.com/download/windows):

```powershell
irm https://ollama.com/install.ps1 | iex
```

The repo wrapper runs the same installer, then checks the version and port:

```powershell
.\scripts\install-ollama.ps1
```

Done when `ollama --version` prints a version and `http://127.0.0.1:11434` answers. Re-check with:

```powershell
.\scripts\check-ollama.ps1
```

Leave Ollama running for everyday routing.

## Install Python, uv, and Git

```powershell
winget install -e --id Python.Python.3.13
winget install --id astral-sh.uv -e
winget install --id Git.Git -e --source winget
```

Python 3.13 is the interpreter for both virtual environments. Done when `python --version`, `uv --version`, and `git --version` each print a version, and `python --version` reports 3.13.

## Pull the default local model

```powershell
ollama pull qwen2.5:3b
```

Done when `ollama list` includes `qwen2.5:3b`.

The host script installs or confirms the toolchain, prints `nvidia-smi`, then pulls the model named in `config/hybrid.toml`:

```powershell
.\scripts\install-host.ps1
```

## Config

Edit [`config/hybrid.toml`](config/hybrid.toml). Defaults:

- `local_backend = "ollama"`
- Ollama `http://127.0.0.1:11434`, model `qwen2.5:3b`
- Unsloth `http://127.0.0.1:8008`, Hugging Face model `unsloth/Qwen2.5-3B-Instruct`
- Cloud `https://generativelanguage.googleapis.com/v1beta/openai/`, model `gemini-4-hydrogen`

Copy `.env.example` to `.env` when you have a cloud API key. Leave the key empty to keep every prompt on the local server.

## Router virtualenv

```powershell
uv venv .venv --python 3.13
.\.venv\Scripts\activate
uv pip install -e ".[dev]"
Copy-Item .env.example .env
hybridllm doctor
```

Without activating the venv:

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
.\.venv\Scripts\hybridllm.exe doctor
```

`hybridllm doctor` reports Ollama reachable. Unsloth down is expected while the Unsloth server is stopped.

The load check prints `ollama`:

```powershell
.\.venv\Scripts\python.exe -c "from hybridllm.config import load_config; print(load_config().local_backend)"
```

The router environment imports without torch:

```powershell
.\.venv\Scripts\python.exe -c "import hybridllm.router; print('router ok')"
```

## Unsloth virtualenv

Install `torchao` first on Windows. Keep this env separate from `.venv`. Docs: [Windows install](https://unsloth.ai/docs/get-started/install/windows-installation), [pip install](https://unsloth.ai/docs/get-started/install/pip-install).

```powershell
uv venv .venv-unsloth --python 3.13
.\.venv-unsloth\Scripts\activate
uv pip install torchao
uv pip install unsloth --torch-backend=auto
python -c "import unsloth; print('unsloth ok')"
```

On this PC, `--torch-backend=auto` selected an XPU wheel and left a stub Unsloth package. The CUDA install that worked here:

```powershell
uv venv .venv-unsloth --python 3.13
uv pip install --python .\.venv-unsloth\Scripts\python.exe torchao
uv pip install --python .\.venv-unsloth\Scripts\python.exe unsloth --torch-backend=cu126
uv pip install --python .\.venv-unsloth\Scripts\python.exe fastapi uvicorn
uv pip install --python .\.venv-unsloth\Scripts\python.exe -e .
.\.venv-unsloth\Scripts\python.exe -c "import unsloth; print('unsloth ok')"
```

That command installed Unsloth 2026.12.9 and `torch 2.14.1+cu126`.

## One GPU at a time

Only one local server holds the GPU.

1. Everyday routing uses Ollama.
2. Before Unsloth, unload Ollama: `.\.venv\Scripts\hybridllm.exe local stop`
3. Start Unsloth with `.\.venv-unsloth\Scripts\python.exe -m hybridllm.unsloth_serve` on port 8008.
4. Stop the Unsloth process before routing through Ollama again.
5. Export GGUF with `.\.venv-unsloth\Scripts\python.exe -m hybridllm.export_gguf`, then keep Unsloth stopped.

This PC has a GeForce 940M, compute capability 5.0, 4 GB VRAM, driver 582.78. Unsloth can load the 4-bit model. Generation fails in bitsandbytes (`named symbol not found` in `ops.cu`). Keep the Unsloth server stopped and route through Ollama. The exported GGUF is registered as `qwen2.5:3b-hybrid`. Use `qwen2.5:3b` or `qwen2.5:3b-hybrid` for the live check.

## Cursor MCP

Cursor starts the local router MCP from `.venv`:

```json
{
  "mcpServers": {
    "hybridllm": {
      "command": "C:\\Users\\Job\\Documents\\GitHub\\hybridllm\\.venv\\Scripts\\python.exe",
      "args": ["-m", "hybridllm.mcp_server"],
      "cwd": "C:\\Users\\Job\\Documents\\GitHub\\hybridllm"
    }
  }
}
```

Tools: `router_status` and `route_prompt`. Unsloth is not exposed. The cloud key stays in `.env`.

## One prompt

With Ollama running and Unsloth stopped:

```powershell
.\.venv\Scripts\hybridllm.exe once --route ollama "What is 2+2?"
```

The command prints JSON with `response`, `prompt_tokens`, `completion_tokens`, and `latency_ms`, and appends the same fields to `data/runs/runs-YYYYMMDD.jsonl`.

Live row from this PC on 16 Dec 2026, 12:53 Europe/Budapest:

```json
{"response": "2 + 2 equals 4.", "route": "ollama", "local_backend": "ollama", "model": "qwen2.5:3b", "prompt_tokens": 36, "completion_tokens": 9, "latency_ms": 17326.156799999808, "escalation_skipped": "cloud_unconfigured", "prompt": "What is 2+2?", "logged_at": "2026-12-16T11:53:08.390432+00:00"}
```
