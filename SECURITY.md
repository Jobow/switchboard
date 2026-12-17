# Security Policy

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
- Prefer HTTPS termination or VPN if the UI/API leave a private network.
- Leave `[audit] log_prompts = false` unless you accept prompt retention risk.
- Do not commit `.env`; rotate tokens and DB passwords if they leak.
- Rate limits (`[rate_limit]`) reduce abuse on a shared host — they are not a full WAF.
- Cloud keys (`SWITCHBOARD_CLOUD_API_KEY`) grant billed API access — treat them like production secrets.
