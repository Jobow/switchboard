from pathlib import Path

import httpx

from switchboard.config import load_config
from switchboard.status import probe_unsloth, status_payload

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def _client(*, unsloth: bool) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.port == 11434 and request.url.path.endswith("/api/tags"):
            return httpx.Response(200, json={"models": [{"name": "qwen"}]})
        if request.url.port == 8008:
            if not unsloth:
                return httpx.Response(503, json={"error": "down"})
            return httpx.Response(200, json={"object": "list", "data": [{"id": "qwen"}]})
        return httpx.Response(503, json={"error": "down"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_status_payload_includes_unsloth() -> None:
    config = load_config(SWITCHBOARD_TOML)
    up = status_payload(config, _client(unsloth=True))
    assert up["ollama"]["up"] is True
    assert up["unsloth"]["up"] is True
    down = status_payload(config, _client(unsloth=False))
    assert down["unsloth"]["up"] is False


def test_probe_unsloth_reports_down() -> None:
    config = load_config(SWITCHBOARD_TOML)
    up, detail = probe_unsloth(_client(unsloth=False), config)
    assert up is False
    assert detail
    payload = status_payload(config, _client(unsloth=True))
    assert payload["unsloth"]["up"] is True
