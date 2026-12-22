from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.passwords import CredentialError
from switchboard.runtime_config import RuntimeConfigStore
from switchboard.serve import create_app
from switchboard.store import ThreadStore

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def _failing_client() -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "down"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def _local_client(*, ollama: bool = True, unsloth: bool = False) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        host = request.url.host
        path = request.url.path
        if host in {"127.0.0.1", "localhost"} and request.url.port == 11434:
            if not ollama:
                return httpx.Response(503, json={"error": "down"})
            if path.endswith("/api/tags"):
                return httpx.Response(200, json={"models": [{"name": "qwen"}]})
            return httpx.Response(200, json={"ok": True})
        if request.url.port == 8008:
            if not unsloth:
                return httpx.Response(503, json={"error": "down"})
            if path.endswith("/models"):
                return httpx.Response(
                    200, json={"object": "list", "data": [{"id": "qwen2.5:3b"}]}
                )
            return httpx.Response(200, json={"ok": True})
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


def _client(
    settings,
    *,
    directory: TeamDirectory | None = None,
    http_client: httpx.Client | None = None,
) -> tuple[TestClient, TeamDirectory]:
    directory = directory or TeamDirectory()
    app = create_app(
        config=settings,
        http_client=http_client or _failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    return TestClient(app), directory


def test_directory_ping_succeeds() -> None:
    assert TeamDirectory().ping() is True


def test_ready_pings_database_instead_of_empty_token(settings) -> None:
    directory = TeamDirectory()
    pinged = {"count": 0}
    original = directory.ping

    def tracked_ping() -> bool:
        pinged["count"] += 1
        return original()

    directory.ping = tracked_ping  # type: ignore[method-assign]
    client, _ = _client(
        settings, directory=directory, http_client=_local_client(ollama=True)
    )
    response = client.get("/ready")
    assert pinged["count"] == 1
    assert response.status_code == 200
    assert response.json()["detail"]["database"] is True


def test_ready_requires_at_least_one_local_runtime(settings) -> None:
    down, _ = _client(settings, http_client=_failing_client())
    assert down.get("/ready").status_code == 503

    unsloth_only, _ = _client(
        settings, http_client=_local_client(ollama=False, unsloth=True)
    )
    ready = unsloth_only.get("/ready")
    assert ready.status_code == 200
    detail = ready.json()["detail"]
    assert detail["ollama"] is False
    assert detail["unsloth"] is True


def test_password_patch_revokes_sessions(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    member, _ = directory.create_user("member", "password1", role="user")
    member_client, _ = _client(settings, directory=directory)
    assert (
        member_client.post(
            "/auth/login", json={"username": "member", "password": "password1"}
        ).status_code
        == 200
    )
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    reset = client.patch(
        f"/admin/users/{member.id}",
        json={"password": "password2"},
    )
    assert reset.status_code == 200
    assert member_client.get("/auth/me").status_code == 401


def test_disable_user_revokes_sessions(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    member, _ = directory.create_user("member", "password1", role="user")
    member_client, _ = _client(settings, directory=directory)
    member_client.post(
        "/auth/login", json={"username": "member", "password": "password1"}
    )
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    disabled = client.patch(
        f"/admin/users/{member.id}",
        json={"is_active": False},
    )
    assert disabled.status_code == 200
    assert member_client.get("/auth/me").status_code == 401


def test_login_is_rate_limited_by_ip(settings) -> None:
    object.__setattr__(settings, "rate_limit_per_minute", 2)
    client, directory = _client(settings)
    directory.create_user("ada", "password1", role="user")
    payload = {"username": "ada", "password": "wrong-password"}
    assert client.post("/auth/login", json=payload).status_code == 401
    assert client.post("/auth/login", json=payload).status_code == 401
    blocked = client.post("/auth/login", json=payload)
    assert blocked.status_code == 429


def test_bootstrap_credential_error_is_logged(
    settings, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("SWITCHBOARD_BOOTSTRAP_ADMIN", "boss:password1")

    def boom(*_args, **_kwargs):
        raise CredentialError("bootstrap failed")

    monkeypatch.setattr(TeamDirectory, "create_user", boom)
    with caplog.at_level("ERROR"):
        create_app(
            config=settings,
            http_client=_failing_client(),
            store=ThreadStore(settings.sqlite_path),
            directory=TeamDirectory(),
        )
    assert "bootstrap" in caplog.text.lower()


def test_routing_put_rejects_invalid_backend_and_non_positive_ints(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    bad_backend = client.put("/admin/routing", json={"local_backend": "llama"})
    assert bad_backend.status_code == 400
    bad_timeout = client.put(
        "/admin/routing", json={"timeouts": {"ollama_seconds": 0}}
    )
    assert bad_timeout.status_code == 400


def test_runtime_config_rejects_bad_values(settings) -> None:
    store = RuntimeConfigStore(settings)
    with pytest.raises(ValueError):
        store.update_routing(
            {"local_backend": "nope"}, directory=None, updated_by=None
        )
    with pytest.raises(ValueError):
        store.update_routing(
            {"policy": {"max_local_chars": 0}}, directory=None, updated_by=None
        )
    with pytest.raises(ValueError):
        store.update_host(
            {"rate_limit": {"requests_per_minute": 0}},
            directory=None,
            updated_by=None,
        )


def test_routing_reset_is_audited_and_host_reset_exists(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    client.put("/admin/routing", json={"policy": {"local_first": True}})
    reset = client.post("/admin/routing/reset")
    assert reset.status_code == 200
    events = client.get("/admin/audit", params={"limit": 20}).json()["data"]
    assert any(row.get("event") == "admin_routing_reset" for row in events)

    client.put("/admin/host", json={"rate_limit": {"requests_per_minute": 11}})
    host_reset = client.post("/admin/host/reset")
    assert host_reset.status_code == 200
    assert host_reset.json()["data"]["source"] == "toml"
    events = client.get("/admin/audit", params={"limit": 20}).json()["data"]
    assert any(row.get("event") == "admin_host_reset" for row in events)
