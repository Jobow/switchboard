from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.audit import append_audit, read_audit
from switchboard.config import load_config
from switchboard.serve import create_app
from switchboard.store import ThreadStore

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"
OLLAMA_CHAT = "http://127.0.0.1:11434/api/chat"


def _ok_client() -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url).endswith("/api/chat"):
            return httpx.Response(
                200,
                json={
                    "model": "qwen",
                    "message": {"role": "assistant", "content": "ok"},
                    "prompt_eval_count": 4,
                    "eval_count": 2,
                    "done": True,
                },
            )
        if str(request.url).endswith("/api/tags"):
            return httpx.Response(200, json={"models": [{"name": "qwen"}]})
        return httpx.Response(404, json={"error": "missing"})

    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_API_TOKENS", "team-secret")
    cfg = load_config(SWITCHBOARD_TOML)
    object.__setattr__(cfg, "sqlite_path", str(tmp_path / "app.sqlite"))
    object.__setattr__(cfg, "audit_dir", str(tmp_path / "audit"))
    object.__setattr__(cfg, "runs_dir", str(tmp_path / "runs"))
    object.__setattr__(cfg, "ollama_timeout_s", 2)
    object.__setattr__(cfg, "cloud_timeout_s", 2)
    object.__setattr__(cfg, "route_deadline_s", 4)
    return cfg


def test_append_audit_stores_routing_fields(tmp_path: Path) -> None:
    path = append_audit(
        audit_dir=tmp_path,
        event="route",
        route="ollama",
        success=True,
        requested_route="auto",
        score=0,
        threshold=4,
        reasons=[],
        fallback=False,
        force_cloud=False,
    )
    row = json.loads(path.read_text(encoding="utf-8").splitlines()[0])
    assert row["requested_route"] == "auto"
    assert row["score"] == 0
    assert row["threshold"] == 4
    assert row["reasons"] == []
    assert row["fallback"] is False
    assert row["force_cloud"] is False


def test_force_cloud_requires_cloud_route(settings) -> None:
    app = create_app(
        config=settings,
        http_client=_ok_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    denied = client.post(
        "/route",
        json={"prompt": "hi", "route": "auto", "force_cloud": True},
        headers=headers,
    )
    assert denied.status_code == 422


def test_route_audit_records_auto_score(settings, tmp_path: Path) -> None:
    app = create_app(
        config=settings,
        http_client=_ok_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    response = client.post(
        "/route",
        json={"prompt": "What is 2+2?", "route": "auto"},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    rows = read_audit(tmp_path / "audit", event="route")
    assert rows
    row = rows[0]
    assert row["requested_route"] == "auto"
    assert row["route"] == "ollama"
    assert row["score"] == 0
    assert row["reasons"] == []
    assert row["force_cloud"] is False


def test_force_cloud_audit_flag(settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    object.__setattr__(settings, "cloud_api_key", "test-key")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "model": "cloud",
                "choices": [{"message": {"role": "assistant", "content": "cloud-ok"}}],
                "usage": {"prompt_tokens": 3, "completion_tokens": 2},
            },
        )

    app = create_app(
        config=settings,
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    response = client.post(
        "/route",
        json={"prompt": "retry this", "route": "cloud", "force_cloud": True},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    rows = read_audit(tmp_path / "audit", event="route")
    assert rows[0]["requested_route"] == "cloud"
    assert rows[0]["force_cloud"] is True
    assert rows[0]["route"] == "cloud"


def test_stream_audit_records_auto_score(settings, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = (
            json.dumps(
                {
                    "model": "qwen",
                    "message": {"role": "assistant", "content": "ok"},
                    "done": True,
                    "prompt_eval_count": 4,
                    "eval_count": 2,
                }
            )
            + "\n"
        )
        return httpx.Response(200, content=body.encode("utf-8"))

    app = create_app(
        config=settings,
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    response = client.post(
        "/route/stream",
        json={"prompt": "What is 2+2?", "route": "auto"},
        headers=headers,
    )
    assert response.status_code == 200
    rows = read_audit(tmp_path / "audit", event="route_stream")
    assert rows
    row = rows[0]
    assert row["requested_route"] == "auto"
    assert row["route"] == "ollama"
    assert row["score"] == 0
    assert row["reasons"] == []
    assert row["force_cloud"] is False


def test_failed_stream_audit_keeps_attempted_route(settings, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url).endswith("/api/tags"):
            return httpx.Response(200, json={"models": [{"name": "qwen"}]})
        return httpx.Response(503, json={"error": "local down"})

    app = create_app(
        config=settings,
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    response = client.post(
        "/route/stream",
        json={"prompt": "What is 2+2?", "route": "auto"},
        headers=headers,
    )
    assert response.status_code == 200
    rows = read_audit(tmp_path / "audit", event="route_stream")
    assert rows
    row = rows[0]
    assert row["success"] is False
    assert row["requested_route"] == "auto"
    assert row["route"] == "ollama"
    assert row["score"] == 0
    assert row["reasons"] == []
    assert row["force_cloud"] is False
