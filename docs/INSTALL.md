# Install Switchboard on Windows

This is the detailed host path. The [root README](../README.md#installation) has the same numbered steps in shorter form.

Open a **new PowerShell** after installers so `PATH` updates. Clone the repo and run commands from the repo root.

Ollama stays on the Windows host GPU. Do not put Ollama in Docker.

## Requirements

| Need | Why |
| --- | --- |
| Windows 10/11 | Documented scripts are PowerShell |
| NVIDIA GPU | Local Ollama chat. This host was measured on 4 GB VRAM |
| Docker Desktop | Team path: Compose runs API + web + MariaDB |
| Python 3.13 | Router venv. The package supports 3.11–3.13 |
| uv | Create `.venv` and install the package |
| Git | Clone and update |
| Ollama | Host runtime on `:11434` |

Unsloth is optional. Cloud is optional: leave `SWITCHBOARD_CLOUD_API_KEY` empty for local-only Auto.

## 1. Ollama

```powershell
irm https://ollama.com/install.ps1 | iex
```

Repo wrapper, which also sets `OLLAMA_KEEP_ALIVE=-1` and `OLLAMA_NUM_PARALLEL=4`:

```powershell
.\scripts\host\install-ollama.ps1
```

Done when `ollama --version` prints a version and `http://127.0.0.1:11434` answers.

## 2. Python, uv, and Git

```powershell
winget install -e --id Python.Python.3.13
winget install --id astral-sh.uv -e
winget install --id Git.Git -e --source winget
```

`.\scripts\host\install-host.ps1` installs the same toolchain, checks NVIDIA, pulls the Modelfile base model, and registers the Switchboard alias. Run it **after** Ollama is installed and `.venv` exists, because register calls `.\.venv\Scripts\switchboard.exe`.

## 3. Docker Desktop

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/). Start it and wait until the engine is ready. Done when `docker compose version` prints a version.

## 4. Router virtualenv

The router venv must import `switchboard.router` **without** torch.

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
.\.venv\Scripts\switchboard.exe doctor
```

Done when `doctor` prints `ollama: up`. Unsloth down is expected while that optional server is stopped.

```powershell
.\.venv\Scripts\python.exe -c "from switchboard.config import load_config; print(load_config().local_backend)"
.\.venv\Scripts\python.exe -c "import switchboard.router; print('router ok')"
```

## 5. Local model, alias, and parallel slots

Committed config names `qwen2.5:1.5b-hybrid`. That tag is a local alias. Pull the base model from [`models/Modelfile`](../models/Modelfile) (`FROM qwen2.5:1.5b`), then register:

```powershell
ollama pull qwen2.5:1.5b
.\.venv\Scripts\switchboard.exe models register
ollama pull nomic-embed-text
.\scripts\host\set-ollama-parallel.ps1
.\scripts\host\check-ollama.ps1
```

Re-run `models register` after a Modelfile context change so the alias picks up `num_ctx 4096`.

This 4 GB host measured four parallel 1.5B chats. Keep `[concurrency].local_inflight` equal to `OLLAMA_NUM_PARALLEL`. `set-ollama-parallel.ps1` writes the User env and restarts host Ollama. After changing that number, restart Compose so Admin Host can read it.

Done when `ollama list` shows `qwen2.5:1.5b-hybrid` and `nomic-embed-text`, and `check-ollama.ps1` prints User `OLLAMA_NUM_PARALLEL` as `4`.

## 6. `.env`

Copy [`.env.example`](../.env.example) if it is not already copied. **Never commit `.env`.** [`scripts/stack/compose-up.ps1`](../scripts/stack/compose-up.ps1) also copies the example when `.env` is missing.

| Variable | What to set |
| --- | --- |
| `SWITCHBOARD_API_TOKENS` | At least one bearer token. Required when `[auth].enabled = true` |
| `SWITCHBOARD_CLOUD_API_KEY` | Optional OpenAI-compatible cloud key |
| `SWITCHBOARD_DB_PASSWORD` / `SWITCHBOARD_DB_ROOT_PASSWORD` | Compose MariaDB passwords. Defaults exist in [`deploy/compose.yaml`](../deploy/compose.yaml) if unset |
| `SWITCHBOARD_BOOTSTRAP_ADMIN` | One-time `username:password` when no admin exists. Remove or rotate after first boot |

Compose sets DB name, host `db`, and user `switchboard` for the API container. A local venv stack needs `SWITCHBOARD_DB_NAME` and a reachable MariaDB so UI login works.

Without that directory, the UI stays on the sign-in screen and `/auth/*` returns `503`. CLI and bearer `POST /route` still work.

## 7. Start Compose

```powershell
.\scripts\stack\compose-up.ps1
```

That runs `docker compose -f deploy/compose.yaml up --build`. Done when `api` and `db` are healthy, `http://127.0.0.1:3000` loads, and `http://127.0.0.1:8080/health` returns `"status": "ok"`.

Stop with `.\scripts\stack\compose-down.ps1`. Host Ollama keeps running.

## 8. First admin

Open `http://127.0.0.1:3000`. Sign in with the bootstrap admin, then create teammates at `/admin/users`. Public signup is closed. Confirm the status line shows `local` or `local+cloud`.

## Local venv, no Docker

MariaDB still needs to be reachable for UI login. Point `SWITCHBOARD_DB_HOST` at `127.0.0.1`.

```powershell
.\scripts\stack\dev-stack.ps1
```

API only:

```powershell
.\.venv\Scripts\switchboard.exe serve
```

UI only (API already on `:8080`):

```powershell
.\scripts\stack\dev-ui.ps1
```

## Optional Unsloth venv

Keep torch out of `.venv`. Only one local server should hold the GPU.

```powershell
uv venv .venv-unsloth --python 3.13
uv pip install --python .\.venv-unsloth\Scripts\python.exe torchao
uv pip install --python .\.venv-unsloth\Scripts\python.exe unsloth --torch-backend=cu126
uv pip install --python .\.venv-unsloth\Scripts\python.exe fastapi uvicorn
uv pip install --python .\.venv-unsloth\Scripts\python.exe -e .
.\.venv\Scripts\switchboard.exe local stop
.\.venv-unsloth\Scripts\python.exe -m switchboard.unsloth_serve
```

The server listens on `:8008`. On older GPUs, prefer Ollama for live routing. GGUF export: `.\.venv-unsloth\Scripts\python.exe -m switchboard.export_gguf` (writes `data/checkpoints`, registers `qwen2.5:3b-hybrid`).

On some machines, `--torch-backend=auto` can pick an XPU wheel and leave a stub package; `cu126` is a reliable CUDA choice on NVIDIA.

## Host scripts

| Script | Role |
| --- | --- |
| `scripts/host/install-ollama.ps1` | Official Ollama install, keep-alive, parallel 4 |
| `scripts/host/install-host.ps1` | Python, uv, Git, NVIDIA PATH, pull, register |
| `scripts/host/set-ollama-parallel.ps1` | Persist `OLLAMA_NUM_PARALLEL` and restart Ollama |
| `scripts/host/check-ollama.ps1` | Version, parallel env, loaded models, port 11434 |
| `scripts/host/prompt.ps1` | One-shot CLI prompt |
| `scripts/host/probe-cloud.py` | List cloud models, then send a short chat |
| `scripts/stack/compose-up.ps1` | Build and start API + web + MariaDB |
| `scripts/stack/compose-down.ps1` | Stop Compose; Ollama stays up |
| `scripts/stack/dev-stack.ps1` | Host API `:8080` + UI `:3000` |
| `scripts/stack/dev-ui.ps1` | Next.js UI only |

## Offline evals

Golden routes run inside pytest. To print the harness directly:

```powershell
.\.venv\Scripts\python.exe -c "from pathlib import Path; from switchboard.config import load_config; from switchboard.eval_harness import load_cases, run_harness; c=load_config(); print(run_harness(load_cases(Path('evals/golden_routes.jsonl')), c))"
```
