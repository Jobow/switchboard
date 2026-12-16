# Team LAN runbook

## Onboard a teammate

1. On the host PC, ensure `.env` has `HYBRID_API_TOKENS` with at least one shared token (comma-separated for multiple).
2. Start the stack from the repo root:

```powershell
.\scripts\dev-stack.ps1
```

3. Teammates open `http://<host-lan-ip>:3000` (not `:8080`). The UI is a MaterialM-style dashboard; it proxies `/api/hybrid/*` to the local API.
4. In **Settings** (header), paste the shared bearer token once (`HYBRID_API_TOKENS`, e.g. `local-dev-token` — not the cloud key). It stays in browser `localStorage` only.
5. Confirm status shows `local` or `local+cloud`, then chat on `/`. Metrics live on `/usage`.

Unauthorized clients calling the API without a token receive `401`.

## Rotate tokens

1. Generate a new token string and add it to `HYBRID_API_TOKENS` (keep the old one temporarily if needed).
2. Restart `hybridllm serve` / `dev-stack.ps1`.
3. Tell teammates to update Settings with the new token.
4. Remove the old token from `.env` and restart again.

Never commit `.env`. Use `.env.example` as the template.

## Read audit logs

Audit rows append to `data/audit/audit-YYYYMMDD.jsonl`:

- `token_fp` — SHA-256 prefix of the bearer token (not the raw secret)
- `route`, `model`, `latency_ms`, token counts, `success` / `error`
- Raw prompts are omitted unless `[audit] log_prompts = true` in `config/hybrid.toml`

Usage summary: `GET /metrics` (auth required) or the Settings → Usage panel.

## Profiles and routing

- Profiles: `chat` (512 tokens), `code` (1024), `concise` (128). Longer outputs use more VRAM/latency on a 3B local model.
- Auto routing uses a scored policy (`local_first = false`). Forced route overrides still win.

## Offline evals

```powershell
.\.venv\Scripts\python.exe -c "from pathlib import Path; from hybridllm.config import load_config; from hybridllm.eval_harness import load_cases, run_harness; c=load_config(); print(run_harness(load_cases(Path('evals/golden_routes.jsonl')), c))"
```
