# API

Base URL on the host: `http://127.0.0.1:8080`. Browser traffic should go through `http://<host-ip>:3000` so the UI can proxy `/api/switchboard/*`.

Authenticated routes accept the `switchboard_session` cookie or `Authorization: Bearer <token>`. Most JSON responses use `{ "success", "data", "error" }`. `/health` and `/ready` return a small status object. Streams are SSE.

Public paths: `/`, `/health`, `/ready`, `/auth/login`, `/auth/register`.

## Health

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/health` | `{"status":"ok"}` |
| `GET` | `/ready` | `200` when ready, `503` otherwise |
| `GET` | `/status` | Runtime reachability and `uploads.max_bytes` |

## Auth

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/auth/login` | Body: `username`, `password`. Sets HttpOnly cookie. Rate-limited |
| `POST` | `/auth/logout` | Clears the session |
| `GET` | `/auth/me` | Current user and saved routing |
| `PUT` | `/auth/settings` | Persist `route`, `profile`, sampling |
| `POST` | `/auth/register` | Always `403` |

## Route

`POST /route` and `POST /route/stream` share this body:

```json
{
  "prompt": "What is 2+2?",
  "messages": null,
  "route": "auto",
  "profile": "chat",
  "temperature": null,
  "max_completion_tokens": null,
  "thread_id": null,
  "attachment_ids": null,
  "force_cloud": false
}
```

Provide `prompt` or `messages`. `route` is `auto` \| `ollama` \| `unsloth` \| `cloud`. `profile` is `chat` \| `code` \| `concise`. Temperature is 0–2. `max_completion_tokens` is 1–4096. `force_cloud` requires `route` `cloud`. At most 50 attachment ids.

Non-stream success `data` includes `response`, `route`, `model`, token counts, `latency_ms`, and explain fields (`score`, `threshold`, `reasons`, fallback). Stream events are SSE JSON with `type` `status`, `thinking`, `token`, `done`, or `error`.

Route calls are rate-limited. A full slot pool can return `429`.

Example:

```powershell
$headers = @{ Authorization = "Bearer $env:SWITCHBOARD_TOKEN" }
Invoke-RestMethod -Method POST -Uri http://127.0.0.1:8080/route -Headers $headers -ContentType "application/json" -Body '{"prompt":"What is 2+2?","route":"auto"}'
```

Do not put a real token in committed scripts.

## Threads and attachments

Session users own threads. Bearer tokens do not get a MariaDB user id, so thread routes that need an owner require UI sign-in.

| Method | Path | Notes |
| --- | --- | --- |
| `GET`/`POST` | `/threads` | List / create (`title`) |
| `GET`/`PATCH`/`DELETE` | `/threads/{id}` | Read, rename, delete |
| `PUT` | `/threads/{id}/messages` | Replace messages |
| `POST` | `/threads/{id}/attachments` | Multipart `file`. Live size cap. Allowed suffixes include text, code, and `.pdf` |
| `GET` | `/threads/{id}/attachments` | List |
| `GET` | `/threads/{id}/attachments/{attachment_id}` | Fetch one |

Oversized uploads return `413`.

## Metrics

`GET /metrics` — members see their own counters. Operators and admins can pass `user_id` or omit it for host totals.

## Admin

Operators can `GET`. Only admins `POST`/`PUT`/`PATCH`/`DELETE`.

| Method | Path | Notes |
| --- | --- | --- |
| `GET`/`POST` | `/admin/users` | List / create (`username`, `password`, `role`) |
| `PATCH` | `/admin/users/{id}` | `role`, `is_active`, `password` |
| `GET`/`DELETE` | `/admin/users/{id}/sessions` | List / revoke |
| `GET`/`PUT` | `/admin/routing` | Live routing overlay |
| `POST` | `/admin/routing/reset` | Restore TOML |
| `GET`/`PUT` | `/admin/host` | Slots, occupancy, overflow, upload cap, rate limits, reported Ollama parallel |
| `POST` | `/admin/host/reset` | Restore TOML |
| `GET` | `/admin/status` | Host snapshot |
| `GET` | `/admin/audit` | Query `limit`, `event`, `user_id`. Prompt text only if `log_prompts` is on |

## Status codes

| Code | Typical cause |
| --- | --- |
| `401` | Missing or invalid session / bearer token |
| `403` | Register disabled, or role too low |
| `413` | Upload over the live cap |
| `429` | Rate limit or slot gate |
| `503` | Account directory not configured |
