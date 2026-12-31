# Security Policy

Operator docs: [docs/README.md](docs/README.md), [team sharing](docs/TEAM.md), [configuration](docs/CONFIGURATION.md).

## Supported versions

| Version | Supported |
| --- | --- |
| `0.1.x` (mainline) | Yes |

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security problems.

Email the maintainer via the address on the [GitHub profile](https://github.com/Jobow) (or use GitHub’s private vulnerability reporting if enabled on this repo), and include:

- A short description of the issue
- Steps to reproduce
- Impact (auth bypass, data exposure, RCE, etc.)
- Whether you have a suggested fix

You should get an acknowledgement within a few days. Please give time to patch before any public disclosure.

## Hardening notes for operators

Switchboard is designed for **trusted private-network / lab** use, not as a hardened internet-facing SaaS.

- Keep `[auth].enabled = true` and set strong `SWITCHBOARD_API_TOKENS`.
- Public UI registration is disabled (`POST /auth/register` returns `403`). Admins create accounts and assign roles. Operators can read Admin; only admins mutate users, routing, and host. Bearer tokens stay operator-scoped.
- Members see only their own `/metrics`. The last active admin cannot be disabled or demoted. Admins can reset passwords and revoke a user’s sessions. Password reset and disable revoke sessions in the API. `POST /auth/login` is rate-limited by client IP.
- `GET /admin/audit` returns recent events without prompt text unless `[audit] log_prompts` is on.
- Treat `SWITCHBOARD_BOOTSTRAP_ADMIN` as a one-time secret: set it only until the first admin exists, then rotate that password and remove the variable from `.env`.
- Prefer HTTPS termination or VPN if the UI/API leave a private network.
- Leave `[audit] log_prompts = false` unless you accept prompt retention risk.
- Do not commit `.env`; rotate tokens and DB passwords if they leak.
- Rate limits (`[rate_limit]`) reduce abuse on a shared host, including login — they are not a full WAF.
- `GET /ready` pings MariaDB when configured and requires at least one local runtime (Ollama or Unsloth). Compose healthchecks use `GET /health`.
- Cloud keys (`SWITCHBOARD_CLOUD_API_KEY`) grant billed API access — treat them like production secrets.
- This host runs 4 local slots. Slot overflow to cloud does not change auth: teammates still need a session or bearer token.
- Teammates use `http://<host-ip>:3000`. Keep `:8080` on the private network with the UI.
