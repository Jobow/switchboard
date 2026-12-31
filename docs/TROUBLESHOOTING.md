# Troubleshooting

Run commands from the repo root. Recheck Ollama with `.\scripts\host\check-ollama.ps1`.

## `doctor` shows `ollama: down`

- Confirm Ollama is running and `http://127.0.0.1:11434` answers.
- Open a new PowerShell after installing Ollama so `PATH` includes it.
- Compose API must use `host.docker.internal:11434`, which Compose sets. Do not point the container at `127.0.0.1`.

## Local model missing

`ollama list` should show `qwen2.5:1.5b-hybrid`. If only `qwen2.5:1.5b` is present:

```powershell
ollama pull qwen2.5:1.5b
.\.venv\Scripts\switchboard.exe models register
```

`.venv` must exist before register.

## UI stuck on sign-in, `/auth/*` returns `503`

The account directory is not configured or MariaDB is unreachable.

- Compose: confirm `db` is healthy and `.env` passwords match Compose.
- Local venv: set `SWITCHBOARD_DB_NAME` and point `SWITCHBOARD_DB_HOST` at the MariaDB host.

CLI and bearer `POST /route` still work without the UI database.

## `401` from the API

Send the session cookie from UI login, or `Authorization: Bearer <token>` matching `SWITCHBOARD_API_TOKENS`. Restart the stack after changing tokens.

## `POST /auth/register` returns `403`

Public signup is closed. An admin creates accounts at `/admin/users`.

## Compose will not start

- Start Docker Desktop and wait until the engine is ready.
- `.\scripts\stack\compose-up.ps1` creates `.env` from the example if it is missing. Set tokens before sharing the host.
- `api` waits on healthy `db`. Check `docker compose -f deploy/compose.yaml ps`.

## Teammate cannot open the UI

They must use `http://<host-ip>:3000`, not `:8080`. The host firewall must allow 3000 on the private network. Do not publish these ports to the internet.

## Auto never uses cloud

That is expected when `SWITCHBOARD_CLOUD_API_KEY` is empty. With a key, short prompts with no cue words stay local. Try a code fence or “Compare … and analyze …”.

## Local replies queue or feel stuck

This host expects 4 local slots and `OLLAMA_NUM_PARALLEL=4`. If parallel is 1, four Switchboard slots still serialize inside Ollama. Run `.\scripts\host\set-ollama-parallel.ps1`, then restart Compose.

When every local slot is busy and cloud is configured, the next turn should overflow immediately.

## Upload rejected

Default cap is 512 KB. Admins can raise it on `/admin/host` (32 KB–20 MB). Allowed files are text, code, and PDF text excerpts. Images are not vision inputs.

## Unsloth and Ollama fight for the GPU

Stop the unused runtime. Before Unsloth: `.\.venv\Scripts\switchboard.exe local stop`. Stop Unsloth before routing through Ollama again. Keep torch in `.venv-unsloth` only.

## `/ready` is `503` but `/health` is ok

`/health` only means the API process is up. `/ready` needs at least one local runtime and, when MariaDB is configured, a successful DB ping.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
cd apps\web; npm test
```

Golden routes: `tests/test_golden_routes.py`. More install detail: [INSTALL.md](INSTALL.md).
