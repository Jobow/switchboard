# Switchboard

**Host GPU LLM router for a Windows PC** — local Ollama for everyday chat, optional cloud escalation, and a team UI on the host.

Accounts, threads, live streaming (status / thinking / tokens), and usage metrics. **Ollama stays on the host** (never Docker). API + UI + MariaDB run via Docker Compose or a local venv.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Python 3.11–3.13](https://img.shields.io/badge/python-3.11%E2%80%933.13-blue.svg)](pyproject.toml)
[![Next.js](https://img.shields.io/badge/UI-Next.js-black.svg)](apps/web)

---

## Why it exists

Most “local LLM” setups are either a single model in a chat box, or a cloud-only stack. Switchboard sits in between:

- **Local-first chat** — Ollama on the host GPU for day-to-day prompts
- **Scored auto-routing** — length, code fences, cue words, and history can escalate to **Cloud** when it helps
- **Team UI on the host** — FastAPI on `:8080`, Switchboard UI on `:3000`, MariaDB accounts, audit JSONL, rate limits
- **Split environments** — router stays lightweight (no torch); optional Unsloth/torch live in `.venv-unsloth`

Validated on modest laptop GPUs (e.g. 4 GB VRAM) with a small Qwen GGUF for responsive local replies.

---

## Features

| Area | What you get |
| --- | --- |
| **Routing** | `auto` policy with score/reasons explainability, or forced **Ollama** / **Unsloth** / **Cloud**; local↔cloud fallback; wall-clock route deadline |
| **Profiles** | `chat` / `code` / `concise` — system prompt, temperature, token caps |
| **Streaming** | SSE phases (`status`, `thinking`, `token`, `done`) with Time / Tokens in the UI |
| **Context** | Chunk, retrieve, summarize, and pack history plus attachments into the local/cloud token budget. Chat **Context** panel shows what was used. Ollama embeddings (`nomic-embed-text`) when available |
| **Uploads** | Text, code, and PDF text extraction. Default cap **512 KB**; admins can raise it on Host (32 KB–20 MB). API and UI enforce the live limit |
| **CLI** | `switchboard` / `sb` — `doctor`, `once`, `batch`, `chat`, `serve`, `local stop`, `models register` |
| **API** | `POST /route`, SSE `/route/stream`, `/status`, `/metrics`, threads, attachments; `POST /auth/register` returns `403` (signup closed) |
| **UI** | Sign-in, multi-turn streaming, attachments, **Document** mode with Markdown / PDF / Word / HTML / Text download, Context panel, routing explain chip, force-cloud, usage mix bars |
| **Admin** | `/admin` for `admin` / `operator`: users, routing, host (including upload cap), per-account usage, audit. Operators view; only admins mutate. Public signup is closed |
| **Team safety** | Bearer tokens and/or session cookies, RBAC, rate limit, audit logs (prompts off by default), secret redaction |
| **Unsloth path** | Separate venv, serve on `:8008`, GGUF export → register with Ollama |
| **Evals** | Offline golden routes in `evals/golden_routes.jsonl` |

---

## Architecture

```text
  Browser                      Host PC
  ┌─────────────────┐          ┌──────────────────────────────────────┐
  │ Switchboard UI  │  proxy   │ FastAPI switchboard :8080              │
  │ Next.js :3000   │ ───────► │  auth · rate limit · audit · threads │
  └─────────────────┘          │         │                            │
                               │    ┌────┴────┬────────────┐          │
                               │    ▼         ▼            ▼          │
                               │ Ollama    Unsloth*     Cloud API     │
                               │ :11434    :8008        (optional)    │
                               │    │                                 │
                               │ MariaDB (accounts) / SQLite fallback │
                               └──────────────────────────────────────┘
  * Both local runtimes may be configured. Auto uses `local_backend`; chat can force Ollama or Unsloth. Keep `local_inflight = 1` unless the host can run two generations.
```

---

## Quick start (Compose)

Open a **new PowerShell** after installers so `PATH` updates. Run from the repo root.

```powershell
# 1) Ollama on the host + a small local model
.\scripts\host\install-ollama.ps1
ollama pull qwen2.5:1.5b-hybrid
ollama pull nomic-embed-text

# 2) Env (never commit .env)
Copy-Item .env.example .env
# Edit .env: SWITCHBOARD_API_TOKENS, optional SWITCHBOARD_CLOUD_API_KEY,
# SWITCHBOARD_DB_* (Compose fills DB host; set passwords as needed),
# and SWITCHBOARD_BOOTSTRAP_ADMIN=user:pass for the first admin (signup is closed)

# 3) API + web + MariaDB (Ollama stays on the host)
.\scripts\stack\compose-up.ps1
```

Open `http://127.0.0.1:3000` (or `http://<host-ip>:3000` from another machine on the same private network). Sign in with the bootstrap admin, then create the rest of the team at `/admin/users`. Public signup is closed.

Stop with `.\scripts\stack\compose-down.ps1`.

### Alternative: local venv (no Docker)

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
.\.venv\Scripts\switchboard.exe doctor
.\scripts\stack\dev-stack.ps1
```

UI details: [`apps/web/README.md`](apps/web/README.md).

---

## Layout

| Path | Role |
| --- | --- |
| `config/switchboard.toml` | Ollama URL, model, Unsloth URL, cloud model, route policy, context budget, upload cap |
| `.env.example` | Template for cloud key, team tokens, DB |
| `scripts/host/` | Ollama + host toolchain installers |
| `scripts/stack/` | Dev stack, UI-only, Compose up/down |
| `apps/web/` | Switchboard Next.js UI |
| `deploy/` | Compose + Dockerfiles (api, web, db — no Ollama) |
| `evals/` | Golden route cases |
| `src/switchboard/` | Router, API, CLI, clients |
| `data/` | Runs, audit, checkpoints (gitignored contents) |

---

## Config & secrets

Edit [`config/switchboard.toml`](config/switchboard.toml) for models, timeouts, routing policy, context packing, and the default upload cap.

Defaults today:

| Backend | Config | Example |
| --- | --- | --- |
| **Ollama** | `[ollama].model` | `qwen2.5:1.5b-hybrid` |
| **Unsloth** | `[unsloth].model` | `qwen2.5:3b` |
| **Cloud** | `[cloud].model` | `gemini-3.5-flash-lite` (OpenAI-compatible Gemini URL) |

Copy `.env.example` → `.env`. **Never commit `.env`.**

| Variable | Purpose |
| --- | --- |
| `SWITCHBOARD_CLOUD_API_KEY` | Optional cloud OpenAI-compatible key |
| `SWITCHBOARD_API_TOKENS` | Comma-separated bearer tokens (required when `[auth].enabled`) |
| `SWITCHBOARD_DB_*` | MariaDB for UI login and per-user threads |
| `SWITCHBOARD_BOOTSTRAP_ADMIN` | One-time `username:password` when no admin exists; remove or rotate after first boot |
| `SWITCHBOARD_OLLAMA_BASE_URL` | Optional override (Compose uses `host.docker.internal:11434`) |
| `SWITCHBOARD_UNSLOTH_BASE_URL` | Optional override (Compose uses `host.docker.internal:8008`) |

Leave the cloud key empty to keep prompts local-only. Without `SWITCHBOARD_DB_NAME` (and a reachable DB), UI auth returns `503`; CLI and bearer `POST /route` still work. Public signup is disabled: admins create UI accounts. Operators can open Admin and read settings, usage, and audit; only admins can change users, routing, or host, reset passwords, or revoke sessions. Password reset and disable revoke that user's sessions. `POST /auth/login` is rate-limited by client IP. `GET /health` is process-up; `GET /ready` checks MariaDB when configured and requires at least one local runtime. Auto uses `local_backend`; chat can force Ollama or Unsloth. Chat sampling follows live profile defaults unless the member sets a custom override. Bearer API tokens stay at operator level. Members see only their own usage on `/usage` and `/metrics`. If a database already has users but no admin, the earliest account is promoted to admin so the host is not locked out. The last active admin cannot be disabled or demoted.

`[context]` packs recent turns, a thread summary, and retrieved attachment chunks into `max_input_tokens_local` (2048) or `max_input_tokens_cloud` (24000). Pull `nomic-embed-text` so retrieval can rank chunks; if embeddings fail, packing still continues with unranked chunks. `[uploads].max_bytes` defaults to 524288 and can be changed live from Admin → Host.

---

## Prompting

**Team on this host**

```powershell
.\scripts\stack\compose-up.ps1
# or: .\scripts\stack\dev-stack.ps1
```

Teammates open `http://<host-ip>:3000` and sign in with an account an admin created. Share a bearer token from `SWITCHBOARD_API_TOKENS` for API clients. UI login needs MariaDB configured.

**CLI** (venv install)

```powershell
.\scripts\host\prompt.ps1 "What is 2+2?"
.\.venv\Scripts\sb.exe once --json "What is 2+2?"
.\.venv\Scripts\sb.exe chat
```

**Tests**

```powershell
.\.venv\Scripts\python.exe -m pytest
cd apps\web; npm test
cd apps\web; npm run test:e2e:install; npm run test:e2e
```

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
| Tooling | uv, pytest, Vitest, PowerShell scripts |

---

## Contributing

Issues and PRs welcome. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE) © Jobow
