# Switchboard UI

Next.js front end for Switchboard — chat, threads, auth, usage metrics, and live Local / Cloud streaming.

The UI proxies `/api/switchboard/*` to the FastAPI router (default `http://127.0.0.1:8080`).

## What it covers

- Sign-in only (MariaDB-backed sessions). Public signup is closed; an admin creates accounts.
- Multi-turn chat with SSE streaming (`status` → `thinking` → `token` → `done`)
- **Auto**, **Ollama**, **Unsloth**, and **Cloud** route labels, routing controls, and model parameters. Sampling follows live profile defaults unless the member sets a custom override.
- Attachments (drag/drop + clipboard) and Time / Tokens footers
- Usage dashboard at `/usage` — members see only their own traffic; operators and admins see host totals
- Host admin at `/admin` for `admin` / `operator` (users, routing, host, usage, audit). Operators view; admins mutate, reset passwords, and revoke sessions. Routing shows both local runtimes; Auto default local applies on the next request.

## Setup

From the repo root, prefer Compose (API + web + MariaDB; Ollama on the host):

```powershell
.\scripts\stack\compose-up.ps1
```

Or the local venv stack:

```powershell
.\scripts\stack\dev-stack.ps1
```

UI only (API already running):

```powershell
cd apps\web
Copy-Item .env.local.example .env.local   # if needed
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Tests

```powershell
npm test
```

## Docs

- Product overview: [../../README.md](../../README.md)
