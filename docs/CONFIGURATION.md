# Configuration

Defaults live in [`config/switchboard.toml`](../config/switchboard.toml). Secrets live in `.env`. Do not put secrets in TOML.

Live Admin overlays in MariaDB can change routing and host knobs without editing the file. `POST /admin/routing/reset` and `POST /admin/host/reset` restore TOML defaults.

## Models

| Backend | Config | Default |
| --- | --- | --- |
| Ollama | `[ollama].model` | `qwen2.5:1.5b-hybrid` |
| Unsloth | `[unsloth].model` | `qwen2.5:3b` |
| Cloud | `[cloud].model` | `gemini-3.5-flash-lite` |

`local_backend` is `ollama` or `unsloth`. Auto uses that backend for local turns. Chat can still force either local runtime.

## Policy, timeouts, profiles

- `[policy] local_first`, `cloud_score_threshold` (4), `max_local_chars` (1200), `history_weight`, `cues`
- `[timeouts] ollama_seconds` 360, `cloud_seconds` 45, `route_deadline_seconds` 480, `local_ttft_seconds` 35
- Profiles `chat` / `code` / `concise` set system prompt, temperature, and `max_completion_tokens` (512 / 256 / 64)

## Concurrency and uploads

- `[concurrency] local_inflight` 4, `cloud_inflight` 4, range 1–16
- `auto_overflow_when_busy` true
- `auto_overflow_wait_seconds` is stored and unused
- `[uploads].max_bytes` 524288 (512 KB). Live range 32 KB–20 MB
- `[rate_limit] requests_per_minute` 30
- `[audit] log_prompts` false

Changing Ollama’s parallel count still needs `scripts/host/set-ollama-parallel.ps1` on the Windows host, then a Compose restart so Admin Host can read the new count.

## Context and pricing

- `[context] max_input_tokens_local` 4096, `max_input_tokens_cloud` 24000, `embed_model` `nomic-embed-text`
- `[pricing]` cloud `$0.30` input / `$2.50` output per 1M tokens (Gemini 3.5 Flash-Lite paid list). Local billed cost is `$0.00`. Kept-local reprices local tokens at the cloud rates.

## Environment

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Purpose |
| --- | --- |
| `SWITCHBOARD_CLOUD_API_KEY` | Optional cloud key |
| `SWITCHBOARD_API_TOKENS` | Comma-separated bearer tokens |
| `SWITCHBOARD_DB_NAME` / `HOST` / `PORT` / `USER` / `PASSWORD` | MariaDB. Compose overrides host/name/user for the API container |
| `SWITCHBOARD_DB_ROOT_PASSWORD` | Compose MariaDB root password |
| `SWITCHBOARD_BOOTSTRAP_ADMIN` | One-time `username:password` when no admin exists |
| `SWITCHBOARD_OLLAMA_BASE_URL` | Override. Compose uses `http://host.docker.internal:11434` |
| `SWITCHBOARD_OLLAMA_NUM_PARALLEL` | Shown on Admin Host. Compose-up copies Windows User `OLLAMA_NUM_PARALLEL` when unset |
| `SWITCHBOARD_UNSLOTH_BASE_URL` | Override. Compose uses `http://host.docker.internal:8008` |

`[auth].enabled` is true in the committed TOML. Without tokens, authenticated routes reject callers.

## Live Admin

Operators can read `/admin/routing` and `/admin/host`. Only admins `PUT` or reset.

Routing overlay keys include `local_backend`, Ollama/cloud/Unsloth models, policy, timeouts, and profiles. Unsloth `hf_model`, `load_in_4bit`, and `max_seq_length` need a process restart after change.

Host overlay keys: `rate_limit`, `concurrency`, `audit`, `uploads`.
