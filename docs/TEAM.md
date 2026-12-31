# Team sharing

Share the host on a trusted private network so teammates can use Switchboard in the browser. Install details: [INSTALL.md](INSTALL.md).

## Onboard a teammate

1. On the host PC, set `.env` tokens, Compose DB passwords, and `SWITCHBOARD_BOOTSTRAP_ADMIN` if no admin exists yet.
2. Start Compose:

```powershell
.\scripts\stack\compose-up.ps1
```

3. Teammates open `http://<host-ip>:3000`, not `:8080`. The UI proxies `/api/switchboard/*` to the local API.
4. They **sign in** with the username and password an admin created. Public signup is closed. Admins create accounts at `/admin/users`.
5. Confirm status shows `local` or `local+cloud`, then chat on `/`. Metrics live on `/usage`.

Usernames are 3–32 characters: letters, numbers, dot, underscore, hyphen. Passwords must be at least 8 characters.

This host runs **4 local slots** and `OLLAMA_NUM_PARALLEL = 4`. A free local slot starts immediately. When every local slot is busy and cloud is configured, the next local or Auto turn overflows to cloud immediately. Operators and admins can read slot counts, live occupancy, and Ollama parallel on `/admin` and `/admin/host`. Only admins change those settings.

**Network:** Treat this as a lab / private-network service. Do not expose `:3000` or `:8080` to the public internet without TLS, auth review, and network controls.

## Roles

| Role | Can do |
| --- | --- |
| `user` | Chat, own threads, own `/usage` and `/metrics`, `/profile` |
| `operator` | Everything a member can do, plus read Admin pages, host totals, and audit |
| `admin` | Operator reads, plus create users, reset passwords, revoke sessions, change routing and host |

Bearer API tokens act as `operator`. They are not a UI password and they cannot mutate admin settings.

The last active admin cannot be disabled or demoted. If a database already has users but no admin, the earliest account is promoted to admin.

## Auth

- **UI:** sign-in sets an HttpOnly `switchboard_session` cookie (14 days). Public signup is closed (`POST /auth/register` returns `403`).
- **API clients:** `Authorization: Bearer <token>` from `SWITCHBOARD_API_TOKENS`.

Unauthorized API clients without a valid session or bearer token receive `401`. Login is rate-limited by client IP.

## Rotate tokens

1. Add the new token to `SWITCHBOARD_API_TOKENS` (keep the old one temporarily if needed).
2. Restart Compose or `switchboard serve`.
3. Tell bearer clients to update.
4. Remove the old token and restart again.

Never commit `.env`. Switchboard **passwords** are per-user in MariaDB. Admins reset them on `/admin/users` or `PATCH /admin/users/{id}`. Password reset and disable revoke that user's sessions.

## Audit logs

Audit rows append to `data/audit/audit-YYYYMMDD.jsonl`:

- `token_fp` — SHA-256 prefix of the bearer token, when bearer auth was used
- `event`, `route`, `model`, `latency_ms`, token counts, `success` / `error`
- `user_id` / `username` when known
- Auto `score`, `threshold`, `reasons`, fallback fields when a route recorded them
- Raw prompts only if `[audit] log_prompts = true`

Read recent events on `/admin/audit` or `GET /admin/audit`. Usage: `/usage` or `GET /metrics`.

## Profiles and routing

- Profiles: `chat` / `code` / `concise`. UI presets stay GPU-safe. **Advanced** in routing controls can raise max tokens up to 2048 in the UI. The API accepts 1–4096.
- Auto uses the scored policy in [ROUTING.md](ROUTING.md).
- PDF uploads are text excerpts, not image/vision.
- While a local reply is slow, **Force cloud** on the assistant message retries the same question on cloud when cloud is up.
