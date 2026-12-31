# Switchboard documentation

Start with the [root README](../README.md) for the product overview and the short Windows install. These pages go deeper.

## Public docs

| Page | Who it is for | What it covers |
| --- | --- | --- |
| [Root README](../README.md) | Everyone | Product, install, first use, routing summary |
| [Install](INSTALL.md) | Host owner | Windows prerequisites, Ollama, venvs, Compose, first admin |
| [Team](TEAM.md) | Host owner and teammates | Sharing `:3000`, accounts, tokens, audit, network |
| [Architecture](ARCHITECTURE.md) | Contributors and operators | Processes, ports, request path, storage |
| [Routing](ROUTING.md) | Operators and API clients | Auto score, slots, overflow, fallback |
| [Configuration](CONFIGURATION.md) | Host owner | TOML defaults, live Admin overlays, `.env` |
| [API](API.md) | CLI / HTTP clients | Auth, route bodies, threads, admin |
| [Troubleshooting](TROUBLESHOOTING.md) | Everyone | Common host, Compose, login, and routing failures |
| [UI notes](../apps/web/README.md) | UI contributors | Next.js setup and UI behavior |
| [Contributing](../CONTRIBUTING.md) | Contributors | Dev setup, tests, PRs |
| [Security](../SECURITY.md) | Operators and reporters | Vulnerability reports and hardening |
| [License](../LICENSE) | Everyone | MIT |

Never commit `.env`, API keys, tokens, passwords, or real audit/run logs. LinkedIn drafts, `docs/media/`, and local operator notes stay off GitHub.
