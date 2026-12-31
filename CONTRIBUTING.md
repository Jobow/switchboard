# Contributing to Switchboard

Thanks for taking an interest. Small, focused PRs are easiest to review.

## Before you start

1. Read the [README](README.md) and the [documentation index](docs/README.md).
2. Open an issue for larger changes so we can align on design first.
3. Never commit secrets (`.env`, API keys, tokens, passwords, real audit/run logs). Do not commit LinkedIn drafts, `docs/media/`, or local operator notes (`docs/HOST_SETUP.md`, `docs/TEAM_RUNBOOK.md`).

## Dev setup

```powershell
uv venv .venv --python 3.13
uv pip install --python .\.venv\Scripts\python.exe -e ".[dev]"
Copy-Item .env.example .env
# Set SWITCHBOARD_API_TOKENS for authenticated API tests / serve
.\.venv\Scripts\switchboard.exe doctor
```

UI (optional):

```powershell
cd apps\web
npm install
npm test
```

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
cd apps\web; npm test
```

Add or update tests with behavioral changes. Prefer failing tests first for bug fixes.

## Code style

- Keep the router venv free of torch; Unsloth/torch belong in `.venv-unsloth`.
- Prefer small modules and explicit error handling.
- Do not mutate shared config/state in place when a copy or new object will do.
- Match existing naming (`switchboard`, not legacy `hybridllm`).

## Pull requests

1. Branch from the current default working branch.
2. Keep the diff scoped — one concern per PR when possible.
3. Describe **why**, how to test, and any config/env changes.
4. Ensure pytest (and UI tests if you touched `apps/web`) pass locally.

## Security reports

Do not open a public issue for vulnerabilities. See [`SECURITY.md`](SECURITY.md).
