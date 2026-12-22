from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.policy import decide_route
from switchboard.router import _other_side
from switchboard.serve import create_app
from switchboard.status import status_payload
from switchboard.store import ThreadStore

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def _runtime_client(*, ollama: bool = True, unsloth: bool = True) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        port = request.url.port
        if port == 11434:
            if not ollama:
                return httpx.Response(503, json={"error": "down"})
            if path.endswith("/api/tags"):
                return httpx.Response(200, json={"models": [{"name": "qwen"}]})
            return httpx.Response(
                200,
                json={
                    "message": {"role": "assistant", "content": "from ollama"},
                    "prompt_eval_count": 1,
                    "eval_count": 1,
                },
            )
        if port == 8008:
            if not unsloth:
                return httpx.Response(503, json={"error": "down"})
            if path.endswith("/models"):
                return httpx.Response(
                    200, json={"object": "list", "data": [{"id": "qwen2.5:3b"}]}
                )
            return httpx.Response(
                200,
                json={
                    "choices": [{"message": {"role": "assistant", "content": "from unsloth"}}],
                    "usage": {"prompt_tokens": 1, "completion_tokens": 1},
                },
            )
        return httpx.Response(503, json={"error": "down"})

    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_API_TOKENS", "team-secret")
    cfg = load_config(SWITCHBOARD_TOML)
    object.__setattr__(cfg, "sqlite_path", str(tmp_path / "app.sqlite"))
    object.__setattr__(cfg, "audit_dir", str(tmp_path / "audit"))
    object.__setattr__(cfg, "ollama_timeout_s", 1)
    object.__setattr__(cfg, "cloud_timeout_s", 1)
    object.__setattr__(cfg, "route_deadline_s", 2)
    object.__setattr__(cfg, "status_timeout_s", 1)
    return cfg


def test_unsloth_base_url_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SWITCHBOARD_UNSLOTH_BASE_URL", "http://host.docker.internal:8008")
    config = load_config(SWITCHBOARD_TOML)
    assert config.unsloth_base_url == "http://host.docker.internal:8008"


def test_http_accepts_forced_unsloth(settings) -> None:
    app = create_app(
        config=settings,
        http_client=_runtime_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=TeamDirectory(),
    )
    client = TestClient(app)
    response = client.post(
        "/route",
        json={"prompt": "hi", "route": "unsloth"},
        headers={"Authorization": "Bearer team-secret"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["route"] == "unsloth"


def test_auto_uses_local_backend_while_forced_routes_stay_explicit(settings) -> None:
    object.__setattr__(settings, "local_backend", "unsloth")
    auto = decide_route("What is 2+2?", settings, route="auto")
    assert auto.chosen == "unsloth"
    forced_ollama = decide_route("What is 2+2?", settings, route="ollama")
    assert forced_ollama.chosen == "ollama"
    forced_unsloth = decide_route("What is 2+2?", settings, route="unsloth")
    assert forced_unsloth.chosen == "unsloth"


def test_forced_local_runtimes_can_fall_back_to_cloud() -> None:
    assert _other_side("ollama", "unsloth") == "cloud"
    assert _other_side("unsloth", "ollama") == "cloud"
    assert _other_side("cloud", "unsloth") == "unsloth"


def test_status_includes_both_local_probes(settings) -> None:
    payload = status_payload(settings, _runtime_client(ollama=True, unsloth=True))
    assert payload["ollama"]["up"] is True
    assert payload["unsloth"]["up"] is True
    assert payload["unsloth"]["model"] == settings.unsloth_model
    down = status_payload(settings, _runtime_client(ollama=True, unsloth=False))
    assert down["unsloth"]["up"] is False
