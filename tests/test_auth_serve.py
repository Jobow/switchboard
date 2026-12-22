from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.audit import append_audit
from switchboard.auth import token_fingerprint, verify_bearer
from switchboard.config import load_config
from switchboard.rate_limit import RateLimiter
from switchboard.serve import create_app
from switchboard.store import ThreadStore


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def _failing_client() -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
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
    return cfg


def test_verify_bearer_accepts_valid_token() -> None:
    assert verify_bearer("Bearer team-secret", ("team-secret",)) == "team-secret"
    assert verify_bearer("Bearer nope", ("team-secret",)) is None
    assert verify_bearer(None, ("team-secret",)) is None


def test_health_is_public(settings) -> None:
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_route_requires_auth(settings) -> None:
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    denied = client.post("/route", json={"prompt": "hi"})
    assert denied.status_code == 401
    ok = client.post(
        "/route",
        json={"prompt": "hi"},
        headers={"Authorization": "Bearer team-secret"},
    )
    assert ok.status_code != 401
    body = ok.json()
    assert body["success"] is False


def test_rate_limit_blocks(settings) -> None:
    object.__setattr__(settings, "rate_limit_per_minute", 2)
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    assert client.post("/route", json={"prompt": "a"}, headers=headers).status_code != 429
    assert client.post("/route", json={"prompt": "b"}, headers=headers).status_code != 429
    third = client.post("/route", json={"prompt": "c"}, headers=headers)
    assert third.status_code == 429


def test_audit_redacts_prompt_by_default(tmp_path: Path) -> None:
    path = append_audit(
        audit_dir=tmp_path,
        event="route",
        token_fp=token_fingerprint("team-secret"),
        route="ollama",
        model="x",
        success=True,
        prompt="secret prompt text",
        log_prompts=False,
        secrets=("team-secret",),
    )
    text = path.read_text(encoding="utf-8")
    assert "secret prompt text" not in text
    assert "token_fp" in text


def test_token_bucket_refill() -> None:
    limiter = RateLimiter(requests_per_minute=1)
    assert limiter.allow("a") is True
    assert limiter.allow("a") is False


def test_thread_crud(settings) -> None:
    store = ThreadStore(settings.sqlite_path)
    app = create_app(
        config=settings, http_client=_failing_client(), store=store
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    created = client.post("/threads", json={"title": "Demo"}, headers=headers)
    assert created.status_code == 200
    thread_id = created.json()["data"]["id"]
    put = client.put(
        f"/threads/{thread_id}/messages",
        json={
            "messages": [
                {"id": "1000-zzzzzz", "role": "user", "content": "hello"},
                {"id": "1000-aaaaaa", "role": "assistant", "content": "hi"},
            ]
        },
        headers=headers,
    )
    assert put.status_code == 200
    got = client.get(f"/threads/{thread_id}", headers=headers)
    assert got.status_code == 200
    messages = got.json()["data"]["messages"]
    assert [item["role"] for item in messages] == ["user", "assistant"]
    assert [item["content"] for item in messages] == ["hello", "hi"]


def test_status_and_metrics(settings, tmp_path: Path) -> None:
    append_audit(
        audit_dir=tmp_path / "audit",
        event="route",
        token_fp="abc",
        route="ollama",
        success=True,
        latency_ms=12.0,
    )
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
    )
    client = TestClient(app)
    headers = {"Authorization": "Bearer team-secret"}
    status = client.get("/status", headers=headers)
    assert status.status_code == 200
    assert status.json()["data"]["auth_enabled"] is True
    metrics = client.get("/metrics", headers=headers)
    assert metrics.status_code == 200
    assert metrics.json()["data"]["requests"] >= 1
