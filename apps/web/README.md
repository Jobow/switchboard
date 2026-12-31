# Switchboard UI

Next.js front end for Switchboard — chat, threads, auth, usage metrics, profile, admin, and live Local / Cloud streaming.

The UI proxies `/api/switchboard/*` to the FastAPI router (default `http://127.0.0.1:8080`).

Full Windows install (Ollama, Python, Docker, Compose, first admin): [root README](../../README.md#installation).

## What it covers

- Sign-in only (MariaDB-backed sessions). Public signup is closed; an admin creates accounts.
- Multi-turn chat with SSE streaming (`status` → `thinking` → `token` → `done`)
- **Auto**, **Ollama**, **Unsloth**, and **Cloud** route labels, routing controls, and model parameters. Auto uses the scored policy in the [root README](../../README.md#routing). The Route summary shows the score, threshold, and reasons. Empty Auto reasons read as `no score signals`. Fallback notes say whether local failed or the first token was slow. Sampling follows live profile defaults unless the member sets a custom override.
- Attachments (drag/drop + clipboard), including PDF text extraction, and Time / Tokens footers. The live size cap comes from `/status` (default 512 KB; admins change it on Host).
- **Context** panel for the packed budget, retrieved files, and thread summary
- **Document** mode: generate a standalone draft and download Markdown, PDF, Word, HTML, or Text
- Usage dashboard at `/usage` — members see only their own traffic; operators and admins see host totals. The same counters appear on Admin → Usage for that scope: requests, errors, local/cloud mix, Auto stays, score escalations, Force cloud, fallbacks, local/cloud wait and tokens, Auto score bands, score reasons, and estimated local billed / cloud billed / kept-local cost
- Profile at `/profile` — account, color theme (Warm, Indigo, Emerald, Violet, Sunset, Rose, Graphite), saved routing, host status, and sign out
- Host admin at `/admin` for `admin` / `operator` (overview, users, routing, host, usage, audit). Operators view; admins mutate, reset passwords, revoke sessions, and set the upload cap. Routing shows both local runtimes; Auto default local applies on the next request.

## Setup

Use the [root README](../../README.md#installation) for host prerequisites and the team Compose path.

From the repo root, Compose (API + web + MariaDB; Ollama on the host):

```powershell
.\scripts\stack\compose-up.ps1
```

Or the local venv stack:

```powershell
.\scripts\stack\dev-stack.ps1
```

UI only (API already running):

```powershell
.\scripts\stack\dev-ui.ps1
```

Or from this directory:

```powershell
cd apps\web
Copy-Item .env.local.example .env.local   # if needed
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Teammates on the private network use `http://<host-ip>:3000`, not the API port.

## Tests

```powershell
npm test
npm run test:e2e:install
npm run test:e2e
```

## Docs

- Product overview, install, and routing: [../../README.md](../../README.md)
- Public docs index: [../../docs/README.md](../../docs/README.md)
- Install, team, API, troubleshooting: [../../docs/INSTALL.md](../../docs/INSTALL.md), [../../docs/TEAM.md](../../docs/TEAM.md), [../../docs/API.md](../../docs/API.md), [../../docs/TROUBLESHOOTING.md](../../docs/TROUBLESHOOTING.md)
