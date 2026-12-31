# Switchboard

**Host GPU LLM router for a Windows PC.** Everyday chat stays on local Ollama. Harder prompts can escalate to an optional cloud model. A small team uses the same host through a browser UI.

Accounts, threads, live streaming (status / thinking / tokens), and usage metrics. **Ollama stays on the host GPU.** API, UI, and MariaDB run via Docker Compose or a local venv.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.11–3.13](https://img.shields.io/badge/python-3.11%E2%80%933.13-blue.svg)](pyproject.toml)
[![Next.js](https://img.shields.io/badge/UI-Next.js-black.svg)](apps/web)

Documentation index: [docs/README.md](docs/README.md). Full list is under [Documentation](#documentation).

---

## What Switchboard is

Switchboard is the control plane in front of models that already live on this machine, plus an optional cloud API.

A teammate opens `http://<host-ip>:3000`, signs in, and chats. Switchboard decides whether that turn runs on the host GPU or in the cloud, packs conversation history and attachments into the chosen model’s token budget, streams the reply, and records usage. The host owner keeps Ollama, secrets, slots, and accounts on one Windows PC.

It was built for modest laptop GPUs, including 4 GB VRAM, using a small Qwen model so local replies stay responsive.

---

## The solution

Most local LLM setups are a single model in a chat box. Most cloud setups send every prompt off the machine. Switchboard sits between those two.

**Local-first chat.** Day-to-day prompts run on Ollama on the host GPU. The default local tag is `qwen2.5:1.5b-hybrid`, registered from [`models/Modelfile`](models/Modelfile) on top of `qwen2.5:1.5b`.

**Scored Auto routing.** Auto does not ask the local model how confident it is. It scores the last user message from length, code fences, cue words, history, attachments, and the Code profile. At or above the threshold (4 by default), the turn goes to **Cloud**. See [Routing](#routing).

**Local slots and overflow.** This host runs **4 local slots** and `OLLAMA_NUM_PARALLEL = 4`. A free local slot starts immediately. When every local slot is busy and cloud is configured, the next local or Auto turn overflows to cloud immediately so teammates are not left waiting inside Ollama.

**Team UI on the host.** FastAPI listens on `:8080`. The Next.js UI listens on `:3000` and proxies `/api/switchboard/*` to the API. MariaDB stores accounts and per-user threads. Public signup is closed. Admins create accounts.

**Ollama stays out of Docker.** The GPU runtime needs the host. Compose runs the API, web UI, and MariaDB. The API reaches host Ollama at `host.docker.internal:11434`.

**Split Python environments.** The router venv stays lightweight and does not import torch. Optional Unsloth and torch live in `.venv-unsloth`.

---

## Who it is for

| Role | What they do |
| --- | --- |
| **Host owner** | Installs Ollama, Docker, and Switchboard on the Windows PC. Sets `.env`, starts Compose, creates the first admin, and manages slots on `/admin/host`. |
| **Teammate** | Opens `http://<host-ip>:3000` on the private network, signs in with an account an admin created, and chats. |
| **API or CLI client** | Calls the FastAPI router with `Authorization: Bearer <token>` from `SWITCHBOARD_API_TOKENS`, or uses `switchboard` / `sb` from the router venv. |

Treat this as a lab or private-network service. Do not expose `:3000` or `:8080` to the public internet without TLS, auth review, and network controls.

---

## Features

| Area | What you get |
| --- | --- |
| **Routing** | Auto scores the last user message against `[policy] cloud_score_threshold`; forced **Ollama** / **Unsloth** / **Cloud**; Route summary with score and reasons; local↔cloud fallback; wall-clock route deadline; slot overflow to cloud |
| **Profiles** | `chat` / `code` / `concise` — system prompt, temperature, token caps |
| **Streaming** | SSE phases (`status`, `thinking`, `token`, `done`) with Time / Tokens in the UI |
| **Context** | Chunk, retrieve, summarize, and pack history plus attachments into the local/cloud token budget. Chat **Context** panel shows what was used. Ollama embeddings (`nomic-embed-text`) when available |
| **Uploads** | Text, code, and PDF text extraction. Default cap **512 KB**; admins can raise it on Host (32 KB–20 MB). API and UI enforce the live limit |
| **CLI** | `switchboard` / `sb` — `doctor`, `once`, `batch`, `chat`, `serve`, `local stop`, `models register` |
| **API** | `POST /route`, SSE `/route/stream`, `/status`, `/metrics`, threads, attachments, auth, admin. `POST /auth/register` returns `403` (signup closed) |
| **UI** | Sign-in, multi-turn streaming, attachments, **Document** mode with Markdown / PDF / Word / HTML / Text download, Context panel, routing explain, force-cloud, `/usage`, `/profile`, and color themes |
| **Admin** | `/admin` for `admin` / `operator`: overview, users, routing, host (slots, occupancy, Ollama parallel, upload cap), usage, audit. Operators view; only admins mutate |
| **Team safety** | Session cookies and/or bearer tokens, RBAC, rate limit, audit logs (prompts off by default), secret redaction |
| **Unsloth path** | Separate `.venv-unsloth`, serve on `:8008`, optional GGUF export → register with Ollama |
| **Evals** | Offline golden routes in `evals/golden_routes.jsonl`, run by pytest |

### Chat and routing

Members pick **Auto**, **Ollama**, **Unsloth**, or **Cloud**, plus a profile and reply length. Auto prefers local and escalates when the score says the prompt needs cloud, or when every local slot is full. Each reply shows a **Route** summary with the chosen backend, score, threshold, and reasons. **Force cloud** retries the same question on the cloud when a local answer is weak or slow.

### Documents and uploads

Chat accepts text, code, and PDF text excerpts. **Document** mode drafts a standalone file and can download Markdown, PDF, Word, HTML, or Text. The live upload cap comes from `/status` (default 512 KB). Admins change it on `/admin/host`.

### Usage

`/usage` shows request, error, local/cloud, token, Auto decision, score, and estimated-cost counters. Members see their own traffic. Operators and admins see host totals, including Admin → Usage drilldown. Local billed cost is `$0.00` on the host GPU. Cloud billed cost uses `[pricing]` rates. Defaults match Gemini 3.5 Flash-Lite paid list prices (`$0.30` input / `$2.50` output per 1M tokens).

### Admin

`/admin` is for `admin` and `operator`. Overview shows host status, live local occupancy, and Ollama parallel. Users, routing, host, usage, and audit each have their own page. Operators can read. Only admins create users, reset passwords, revoke sessions, or change routing and host settings. `/admin/host` shows local/cloud slots, live occupancy, reported `OLLAMA_NUM_PARALLEL`, overflow, upload cap, and rate limits.

### Safety

UI login uses an HttpOnly `switchboard_session` cookie. API clients send a bearer token. Login is rate-limited by client IP. Audit rows go to `data/audit/audit-YYYYMMDD.jsonl` without raw prompts unless `[audit] log_prompts = true`. Bearer API tokens stay at operator level. The last active admin cannot be disabled or demoted.

---

## Architecture

```text
  Browser                      Host PC
  ┌─────────────────┐          ┌──────────────────────────────────────┐
  │ Switchboard UI  │  proxy   │ FastAPI switchboard :8080            │
  │ Next.js :3000   │ ───────► │  auth · rate limit · audit · threads │
  └─────────────────┘          │         │                            │
                               │    ┌────┴────┬────────────┐          │
                               │    ▼         ▼            ▼          │
                               │ Ollama    Unsloth*     Cloud API     │
                               │ :11434    :8008        (optional)    │
                               │    │                                 │
                               │ MariaDB (accounts) / SQLite fallback │
                               └──────────────────────────────────────┘
  * Both local runtimes may be configured. Auto uses `local_backend`; chat can force Ollama or Unsloth. This host runs `local_inflight = 4` and `OLLAMA_NUM_PARALLEL = 4`. When every local slot is busy and cloud is configured, the next teammate overflows to cloud immediately.
```

Without MariaDB, CLI and bearer `POST /route` still work. UI login and per-user threads need `SWITCHBOARD_DB_NAME` and a reachable database. SQLite stores threads only when no MariaDB directory is configured.

`GET /health` means the API process is up. `GET /ready` checks MariaDB when configured and requires at least one local runtime.

---

## Requirements

| Need | Why |
| --- | --- |
| **Windows 10/11** | Install scripts and the documented host path are PowerShell on Windows. Clone this repo with Git first |
| **NVIDIA GPU** | Local Ollama chat. This host was measured on a 4 GB laptop GPU |
| **Docker Desktop** | Team path: Compose runs API + web + MariaDB. Start Docker Desktop and wait until the engine is ready |
| **Python 3.13** | Router venv. The package supports 3.11–3.13 |
| **uv** | Create `.venv` and install the package |
| **Git** | Clone and update the repo |
| **Ollama** | Host GPU runtime on `:11434`. Do not put Ollama in Docker |
| **MariaDB** | Provided by Compose for UI login. A local MariaDB also works for the venv stack |

Unsloth is optional. Cloud is optional: leave `SWITCHBOARD_CLOUD_API_KEY` empty to keep Auto local-only.

Open a **new PowerShell** after installers so `PATH` updates. Run commands from the repo root.

---

## Installation

Clone this repository and run every command from the repo root. The longer host guide is [docs/INSTALL.md](docs/INSTALL.md).

### 1. Install Ollama

Official Windows install:

```powershell
irm https://ollama.com/install.ps1 | iex
```

Repo wrapper (same installer, then version and port check):

```powershell
.\scripts\host\install-ollama.ps1
```

Done when `ollama --version` prints a version and `http://127.0.0.1:11434` answers. Leave Ollama running. Recheck later with `.\scripts\host\check-ollama.ps1`.

### 2. Install Python, uv, and Git

```powershell
winget install -e --id Python.Python.3.13
winget install --id astral-sh.uv -e
winget install --id Git.Git -e --source winget
```

Done when `python --version` reports 3.13 and `uv` / `git` each print a version.

`.\scripts\host\install-host.ps1` installs the same toolchain, checks NVIDIA, pulls the Modelfile base model, and registers the Switchboard alias. Run it **after** Ollama is installed and `.venv` exists, because register calls `.\.venv\Scripts\switchboard.exe`.

### 3. Install Docker Desktop

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) for the team Compose path. Start it and wait until the engine is ready.

Done when `docker compose version` prints a version.

### 4. Create the router venv

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
.\.venv\Scripts\switchboard.exe doctor
```

Done when `doctor` prints `ollama: up`. Unsloth down is expected while that optional server is stopped.

### 5. Pull the local model, register the alias, set parallel slots

Committed config names `qwen2.5:1.5b-hybrid`. That tag is a local alias. Pull the base model from the Modelfile `FROM` line, then register:

```powershell
ollama pull qwen2.5:1.5b
.\.venv\Scripts\switchboard.exe models register
ollama pull nomic-embed-text
.\scripts\host\set-ollama-parallel.ps1
.\scripts\host\check-ollama.ps1
```

`models register` creates `[ollama].model` from [`models/Modelfile`](models/Modelfile), which starts `FROM qwen2.5:1.5b`. Re-run `models register` after a Modelfile context change so the alias picks up `num_ctx 4096`.

This 4 GB host measured four parallel 1.5B chats. Keep `[concurrency].local_inflight` equal to `OLLAMA_NUM_PARALLEL`. `set-ollama-parallel.ps1` writes the User env and restarts host Ollama. After changing that number, restart Compose so Admin Host can read it.

Done when `ollama list` shows `qwen2.5:1.5b-hybrid` and `nomic-embed-text`, and `check-ollama.ps1` prints User `OLLAMA_NUM_PARALLEL` as `4`.

### 6. Fill `.env`

Copy [`.env.example`](.env.example) if step 4 did not already. Edit `.env`. **Never commit `.env`.** [`scripts/stack/compose-up.ps1`](scripts/stack/compose-up.ps1) also copies `.env.example` when `.env` is missing.

| Variable | What to set |
| --- | --- |
| `SWITCHBOARD_API_TOKENS` | At least one bearer token. Required when `[auth].enabled = true` |
| `SWITCHBOARD_CLOUD_API_KEY` | Optional OpenAI-compatible cloud key |
| `SWITCHBOARD_DB_PASSWORD` / `SWITCHBOARD_DB_ROOT_PASSWORD` | Compose MariaDB passwords. Defaults exist in [`deploy/compose.yaml`](deploy/compose.yaml) if unset |
| `SWITCHBOARD_BOOTSTRAP_ADMIN` | One-time `username:password` when no admin exists. Remove or rotate after first boot |
| `SWITCHBOARD_DB_NAME` | Compose sets DB name, host `db`, and user `switchboard` for the API container. For a local venv stack, set name, host `127.0.0.1`, user, and password so UI login works |

Without a reachable database, the UI stays on the sign-in screen and `/auth/*` returns `503`. CLI and bearer `POST /route` still work.

### 7. Start the stack

Compose is the team path. It builds and starts API, web, and MariaDB. Ollama stays on the host.

```powershell
.\scripts\stack\compose-up.ps1
```

That runs `docker compose -f deploy/compose.yaml up --build`. Done when `api` and `db` are healthy and `http://127.0.0.1:3000` loads. `http://127.0.0.1:8080/health` should return `"status": "ok"`.

Stop with:

```powershell
.\scripts\stack\compose-down.ps1
```

### 8. Sign in and create the team

Open `http://127.0.0.1:3000` on the host, or `http://<host-ip>:3000` from another machine on the same private network. Teammates use `:3000`, not `:8080`.

Sign in with the bootstrap admin, then create the rest of the team at `/admin/users`. Public signup is closed. Confirm the status line shows `local` or `local+cloud`, then chat on `/`.

### Alternative: local venv, no Docker

MariaDB still needs to be reachable for UI login. Point `SWITCHBOARD_DB_HOST` at `127.0.0.1` (or your MariaDB host). CLI routing works without the database.

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
.\.venv\Scripts\switchboard.exe doctor
.\scripts\stack\dev-stack.ps1
```

UI only (API already running on `:8080`):

```powershell
.\scripts\stack\dev-ui.ps1
```

UI details: [`apps/web/README.md`](apps/web/README.md).

---

## First use

After sign-in, the left rail opens:

| Path | Who | What |
| --- | --- | --- |
| `/` | Members | Chat, threads, attachments, Document mode, Context, routing |
| `/usage` | Members | Own usage; operators/admins see host totals |
| `/profile` | Members | Account, color theme, saved routing, host status, sign out |
| `/admin` | `admin` / `operator` | Overview, including local slots and Ollama parallel |
| `/admin/users` | `admin` / `operator` | Accounts, roles, sessions |
| `/admin/routing` | `admin` / `operator` | Score bar, local-first, models, timeouts, profiles |
| `/admin/host` | `admin` / `operator` | Local/cloud slots, live occupancy, Ollama parallel, overflow, upload cap, rate limits |
| `/admin/usage` | `admin` / `operator` | Host usage and per-account drilldown |
| `/admin/audit` | `admin` / `operator` | Recent audit events |

On `/`, start a thread, leave routing on **Auto**, and send a short prompt such as “What is 2+2?”. That stays local. A prompt with a code fence or two cue words such as “compare” and “analyze” can go to cloud when a cloud key is set.

Use **Document** when you want a downloadable draft. Open **Context** to see packed history and retrieved attachment chunks. Color themes: Warm (default), Indigo, Emerald, Violet, Sunset, Rose, Graphite. Appearance (color theme plus light or dark mode) is on `/profile` and the left rail.

---

## Routing

Chat sends one of **Auto**, **Ollama**, **Unsloth**, or **Cloud**. Forced routes skip the scorer and go to the chosen backend. If every local slot is busy and cloud is configured, the next local turn overflows to cloud immediately.

**Auto** scores the last user message before any model answers. The score is a heuristic in [`src/switchboard/policy.py`](src/switchboard/policy.py). The local model is not asked how confident it is. Defaults live in [`config/switchboard.toml`](config/switchboard.toml) under `[policy]`:

| Signal | Default points |
| --- | --- |
| Length over half of `max_local_chars` (600) | +2 |
| Length over `max_local_chars` (1200) | +4 |
| Code fence (` ``` `) | +4 |
| Cue words (`step by step`, `prove`, `compare`, `analyze`, `implement`) | +2 each, capped at +4 |
| Chat history | +1 when the thread has more than 2 messages; more than 4 messages still adds +1 with default `history_weight` |
| Attachments | +2, or +4 if the prompt is also over 400 characters or contains a code fence |
| **Code** profile with a fence or a prompt over 600 characters | +2 |

If the total is **at least** `cloud_score_threshold` (**4** by default), Auto chooses cloud. Below 4, Auto stays on `local_backend` (Ollama by default). One cue word alone stays local. Two cue words together, a code fence, or a long prompt can leave the laptop on their own.

A short hard line with no cue words, no code fence, and no attachment still scores 0 and stays local. Auto does not read meaning and does not ask the local model how sure it is.

After the choice, Switchboard packs history and attachments into that backend’s token budget. The reply **Route** summary shows the chosen route, the score against the threshold, and the reasons. If Auto found no score signals, Route says `no score signals` with `score 0 < 4`. Golden cases in [`evals/golden_routes.jsonl`](evals/golden_routes.jsonl) lock these examples: “What is 2+2?” stays local; “Compare these two sorting methods and analyze tradeoffs.” and a fenced code block go to cloud.

Overrides and later fallback:

- `local_first = true` keeps Auto on the local backend and skips the score.
- If the score says cloud but the cloud key is missing, the request stays local and Route records that cloud was skipped.
- If the chosen side fails, Switchboard can try the other side, unless the wall-clock route deadline is already spent.
- On streaming, if local produces no first token within `local_ttft_seconds` (35), and cloud is configured, the same question falls back to cloud.
- Fallback is only local failure or a slow first token. A fast but weak local answer stays local. Use **Force cloud** on that reply to retry the same question on the cloud.

Leave the cloud key empty to keep Auto local-only. Admins can change the live score bar and local-first flag on `/admin/routing`.

Usage at `/usage` (and Admin → Usage) shows the same request, error, local/cloud, token, Auto decision, score, and estimated-cost counters for the same scope. Local and cloud counts come from completed routes; failed requests that never settled on a route are counted as other so the totals still add up to requests. Estimated cost sits beside those counters: local billed is `$0.00` on the host GPU, cloud billed uses `[pricing]` rates, and kept local reprices local tokens at the cloud rates. Members see only their own traffic.

---

## Optional Unsloth

Keep torch out of the router venv. Only one local server should hold the GPU at a time. Everyday routing uses Ollama. Before Unsloth: `.\.venv\Scripts\switchboard.exe local stop`.

```powershell
uv venv .venv-unsloth --python 3.13
uv pip install --python .\.venv-unsloth\Scripts\python.exe torchao
uv pip install --python .\.venv-unsloth\Scripts\python.exe unsloth --torch-backend=cu126
uv pip install --python .\.venv-unsloth\Scripts\python.exe fastapi uvicorn
uv pip install --python .\.venv-unsloth\Scripts\python.exe -e .
.\.venv-unsloth\Scripts\python.exe -m switchboard.unsloth_serve
```

The server listens on `[unsloth].base_url` (default `http://127.0.0.1:8008`) and exposes OpenAI-compatible `/v1/models` and `/v1/chat/completions`. Set `local_backend = "unsloth"` or force **Unsloth** in chat.

On some machines, `--torch-backend=auto` can pick an XPU wheel and leave a stub package; `cu126` is a reliable CUDA choice when you have an NVIDIA GPU.

To export the Unsloth weights to GGUF and register them with Ollama:

```powershell
.\.venv-unsloth\Scripts\python.exe -m switchboard.export_gguf
```

That writes under `data/checkpoints` and registers `qwen2.5:3b-hybrid`. Point `[ollama].model` at that tag if you want chat to use it. Stop Unsloth before routing through Ollama again.

On older GPUs, prefer Ollama for live routing. Unsloth may load a 4-bit model on low VRAM even when generation is unreliable. Treat it as a fine-tune/export path, not the primary chat backend.

Probe a configured cloud key (lists models, then sends a short chat):

```powershell
.\.venv\Scripts\python.exe .\scripts\host\probe-cloud.py
```

---

## Configuration and secrets

Edit [`config/switchboard.toml`](config/switchboard.toml) for models, timeouts, [routing policy](#routing), context packing, concurrency, and the default upload cap. Do not put secrets in TOML.

Defaults today:

| Backend | Config | Example |
| --- | --- | --- |
| **Ollama** | `[ollama].model` | `qwen2.5:1.5b-hybrid` |
| **Unsloth** | `[unsloth].model` | `qwen2.5:3b` |
| **Cloud** | `[cloud].model` | `gemini-3.5-flash-lite` (OpenAI-compatible Gemini URL) |

This host sets `[concurrency] local_inflight = 4` and `cloud_inflight = 4`, with `auto_overflow_when_busy = true`. Admins can change live slot settings on `/admin/host`. Changing Ollama’s parallel count still needs `scripts/host/set-ollama-parallel.ps1` on the Windows host.

Copy `.env.example` → `.env`. **Never commit `.env`.**

| Variable | Purpose |
| --- | --- |
| `SWITCHBOARD_CLOUD_API_KEY` | Optional cloud OpenAI-compatible key |
| `SWITCHBOARD_API_TOKENS` | Comma-separated bearer tokens (required when `[auth].enabled`) |
| `SWITCHBOARD_DB_NAME` / `HOST` / `PORT` / `USER` / `PASSWORD` | MariaDB for UI login and per-user threads |
| `SWITCHBOARD_DB_ROOT_PASSWORD` | Compose MariaDB root password |
| `SWITCHBOARD_BOOTSTRAP_ADMIN` | One-time `username:password` when no admin exists; remove or rotate after first boot |
| `SWITCHBOARD_OLLAMA_BASE_URL` | Optional override (Compose uses `host.docker.internal:11434`) |
| `SWITCHBOARD_OLLAMA_NUM_PARALLEL` | Host Ollama parallel count shown on Admin → Host. Compose-up copies Windows User `OLLAMA_NUM_PARALLEL` when unset. Keep this equal to local slots |
| `SWITCHBOARD_UNSLOTH_BASE_URL` | Optional override (Compose uses `host.docker.internal:8008`) |

Leave the cloud key empty to keep prompts local-only. Compose sets `SWITCHBOARD_DB_NAME` for the API container. A local venv stack needs `SWITCHBOARD_DB_NAME` and a reachable MariaDB. Without that directory, UI auth returns `503`; CLI and bearer `POST /route` still work. Public signup is disabled: admins create UI accounts. Operators can open Admin and read settings, usage, and audit; only admins can change users, routing, or host, reset passwords, or revoke sessions. Password reset and disable revoke that user's sessions. `POST /auth/login` is rate-limited by client IP. Auto uses `local_backend`; chat can force Ollama or Unsloth. Chat sampling follows live profile defaults unless the member sets a custom override. Bearer API tokens stay at operator level. Members see only their own usage on `/usage` and `/metrics`. If a database already has users but no admin, the earliest account is promoted to admin so the host is not locked out. The last active admin cannot be disabled or demoted.

`[context]` packs recent turns, a thread summary, and retrieved attachment chunks into `max_input_tokens_local` (4096) or `max_input_tokens_cloud` (24000). Chat Long and Document mode request up to 2048 reply tokens. Pull `nomic-embed-text` so retrieval can rank chunks; if embeddings fail, packing still continues with unranked chunks. `[uploads].max_bytes` defaults to 524288 and can be changed live from Admin → Host.

---

## Team sharing

1. On the host PC, set `.env` tokens and MariaDB, then start Compose.
2. Teammates open `http://<host-ip>:3000` (not `:8080`). The UI proxies `/api/switchboard/*` to the local API.
3. They **sign in** with the username and password an admin created. Public signup is closed.
4. Direct API clients still send `Authorization: Bearer <token>` from `SWITCHBOARD_API_TOKENS`. That token is not the UI password.

Unauthorized API clients without a valid session or bearer token receive `401`.

To rotate API tokens: add the new token to `SWITCHBOARD_API_TOKENS`, restart the stack, tell bearer clients to update, then remove the old token and restart again. Switchboard passwords are per-user in MariaDB. Rotate those in the UI or API, not via `SWITCHBOARD_API_TOKENS`.

---

## API

Authenticated routes accept a session cookie or `Authorization: Bearer <token>`.

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/health` | Process up |
| `GET` | `/ready` | MariaDB (when configured) + at least one local runtime |
| `POST` | `/auth/login` | Sets HttpOnly session cookie; rate-limited |
| `POST` | `/auth/logout` | Clears the session |
| `GET` | `/auth/me` | Current user and saved routing |
| `PUT` | `/auth/settings` | Persist route, profile, sampling |
| `POST` | `/auth/register` | Always `403` |
| `GET` | `/status` | Ollama / Unsloth / cloud reachability and live upload cap |
| `GET` | `/metrics` | Usage counters for the caller’s scope |
| `POST` | `/route` | Non-streaming route |
| `POST` | `/route/stream` | SSE stream |
| `GET`/`POST` | `/threads` | List / create threads |
| `GET`/`PATCH`/`DELETE` | `/threads/{id}` | Read, rename, delete |
| `PUT` | `/threads/{id}/messages` | Replace thread messages |
| `POST`/`GET` | `/threads/{id}/attachments` | Upload / list attachments |
| `GET` | `/threads/{id}/attachments/{attachment_id}` | Fetch one attachment |
| `GET`/`POST` | `/admin/users` | List / create (create is admin-only) |
| `PATCH` | `/admin/users/{id}` | Role, disable, password reset (admin) |
| `GET`/`DELETE` | `/admin/users/{id}/sessions` | List / revoke sessions |
| `GET`/`PUT` | `/admin/routing` | Live routing overlay |
| `POST` | `/admin/routing/reset` | Restore toml defaults |
| `GET`/`PUT` | `/admin/host` | Live host overlay, slot occupancy, and reported Ollama parallel |
| `POST` | `/admin/host/reset` | Restore toml defaults |
| `GET` | `/admin/status` | Admin host snapshot |
| `GET` | `/admin/audit` | Recent events; prompt text only if `[audit] log_prompts` |

---

## CLI

From the router venv:

```powershell
.\.venv\Scripts\switchboard.exe doctor
.\scripts\host\prompt.ps1 "What is 2+2?"
.\.venv\Scripts\sb.exe once --json "What is 2+2?"
.\.venv\Scripts\sb.exe chat
.\.venv\Scripts\sb.exe local stop
.\.venv\Scripts\switchboard.exe models register
```

Bare prompts are treated as `once`. Force a backend with `--route ollama`, `--route unsloth`, `--route cloud`, or `--route auto`.

---

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
.\.venv\Scripts\python.exe -m pytest --cov=switchboard --cov-report=term-missing
cd apps\web; npm test
cd apps\web; npm run test:e2e:install; npm run test:e2e
```

Golden route cases run as part of pytest (`tests/test_golden_routes.py`, `tests/test_eval_harness.py`).

---

## Layout

| Path | Role |
| --- | --- |
| `config/switchboard.toml` | Ollama URL, model, Unsloth URL, cloud model, route policy, context budget, upload cap, pricing, slots |
| `.env.example` | Template for cloud key, team tokens, DB, bootstrap admin |
| `scripts/host/` | `install-host`, `install-ollama`, `set-ollama-parallel`, `check-ollama`, `prompt`, `probe-cloud` |
| `scripts/stack/` | `dev-stack`, `dev-ui`, Compose up/down |
| `apps/web/` | Switchboard Next.js UI |
| `deploy/` | Compose + Dockerfiles (api, web, db — no Ollama) |
| `evals/` | Golden route cases |
| `src/switchboard/` | Router, API, CLI, clients, context packing |
| `models/Modelfile` | Ollama alias created by `models register` |
| `data/` | Runs, audit, checkpoints (gitignored contents) |

---

## Stack

| Layer | Tech |
| --- | --- |
| Router | Python 3.11–3.13, FastAPI, uvicorn, httpx |
| Local | Ollama (host); optional Unsloth + torch |
| Cloud | OpenAI-compatible HTTP (e.g. Gemini) |
| UI | Next.js, React, Tailwind |
| Persistence | MariaDB (accounts/threads) or SQLite threads |
| Deploy | Docker Compose (`deploy/`) for api + web + db |
| Tooling | uv, pytest, Vitest, Playwright, PowerShell scripts |

---

## Documentation

| Page | Contents |
| --- | --- |
| [docs/README.md](docs/README.md) | Documentation index |
| [docs/INSTALL.md](docs/INSTALL.md) | Windows install, scripts, optional Unsloth |
| [docs/TEAM.md](docs/TEAM.md) | Sharing, roles, tokens, audit |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Processes, ports, request path |
| [docs/ROUTING.md](docs/ROUTING.md) | Auto score, slots, fallback |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | TOML, Admin overlays, `.env` |
| [docs/API.md](docs/API.md) | HTTP auth and route bodies |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Common host and Compose failures |
| [apps/web/README.md](apps/web/README.md) | UI setup and behavior |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev setup, tests, pull requests |
| [SECURITY.md](SECURITY.md) | Vulnerability reports and hardening |
| [LICENSE](LICENSE) | MIT |

## Contributing

Issues and PRs welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © Jobow
