# Architecture

Switchboard is a Windows host control plane. Ollama runs on the GPU. The API, web UI, and MariaDB run in Docker Compose or as a local venv stack.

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
```

\*Optional. Everyday routing uses Ollama. Only one local server should hold the GPU.

## Processes and ports

| Piece | Port | Where it runs |
| --- | --- | --- |
| Next.js UI | 3000 | Compose `web` or `npm run dev` |
| FastAPI API | 8080 | Compose `api` or `switchboard serve` |
| Ollama | 11434 | Windows host only |
| Unsloth serve | 8008 | Optional `.venv-unsloth` |
| MariaDB | 3306 | Compose `db` (not published) or a local server |

Compose reaches host Ollama at `host.docker.internal:11434` and Unsloth at `host.docker.internal:8008`. The UI proxies `/api/switchboard/*` to the API (`SWITCHBOARD_API_PROXY` in Compose is `http://api:8080`).

## Request path

1. The browser talks to `:3000`. Direct API clients talk to `:8080`.
2. Auth middleware accepts a session cookie or a bearer token, except public paths: `/`, `/health`, `/ready`, `/auth/login`, `/auth/register`.
3. A route request is scored (Auto) or forced, then packed into the chosen backend’s token budget.
4. A slot gate admits the turn. If every local slot is busy, overflow is allowed, and cloud is configured, the turn takes a cloud slot immediately.
5. The reply streams as SSE (`status`, `thinking`, `token`, `done`) or returns a JSON envelope.
6. Audit JSONL and usage metrics record the turn. Prompts stay out of audit unless `log_prompts` is on.

## Storage

| Data | Store |
| --- | --- |
| UI accounts, sessions, per-user threads, attachments, live Admin overlays | MariaDB when configured |
| CLI / bearer threads when MariaDB is not configured | SQLite at `data/app.sqlite` |
| Audit | `data/audit/audit-YYYYMMDD.jsonl` |
| Run logs | `data/runs/` |

Without MariaDB, CLI and bearer `POST /route` still work. UI login and per-user threads need the database.

## Health

- `GET /health` — process up (`{"status":"ok"}`). Compose healthchecks use this.
- `GET /ready` — MariaDB ping when configured, and at least one local runtime (Ollama or Unsloth). Returns `503` when not ready.
- `GET /status` — Ollama / Unsloth / cloud reachability and the live upload cap. Auth required.

## Python environments

| Environment | Role |
| --- | --- |
| `.venv` | Router CLI, API, tests. No torch. |
| `.venv-unsloth` | Unsloth, torch, `:8008` serve, GGUF export |

## Code map

| Path | Role |
| --- | --- |
| `src/switchboard/serve.py` | FastAPI app |
| `src/switchboard/router.py` | Route, stream, overflow, fallback |
| `src/switchboard/policy.py` | Auto score |
| `src/switchboard/gate.py` | Local/cloud slot gate |
| `src/switchboard/context/` | Chunk, embed, retrieve, pack |
| `src/switchboard/runtime_config.py` | TOML plus live Admin overlays |
| `config/switchboard.toml` | Defaults. No secrets. |
| `apps/web/` | Next.js UI |
| `deploy/` | Compose and Dockerfiles |

Routing details: [ROUTING.md](ROUTING.md). Config keys: [CONFIGURATION.md](CONFIGURATION.md).
