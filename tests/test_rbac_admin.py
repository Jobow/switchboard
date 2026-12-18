from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.policy import decide_route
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


def _client(settings, directory: TeamDirectory | None = None) -> tuple[TestClient, TeamDirectory]:
    directory = directory or TeamDirectory()
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    return TestClient(app), directory


def test_public_register_disabled(settings) -> None:
    client, _ = _client(settings)
    res = client.post(
        "/auth/register",
        json={"username": "ada", "password": "password1"},
    )
    assert res.status_code == 403
    assert res.json()["error"] == "registration_disabled"


def test_admin_creates_user_and_role_gates(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    directory.create_user("ops", "password1", role="operator")
    directory.create_user("member", "password1", role="user")

    assert (
        client.post(
            "/auth/login", json={"username": "member", "password": "password1"}
        ).status_code
        == 200
    )
    assert client.get("/admin/users").status_code == 403
    assert client.get("/admin/routing").status_code == 403
    client.post("/auth/logout")

    assert (
        client.post(
            "/auth/login", json={"username": "ops", "password": "password1"}
        ).status_code
        == 200
    )
    listed = client.get("/admin/users")
    assert listed.status_code == 200
    assert len(listed.json()["data"]) >= 3
    assert (
        client.post(
            "/admin/users",
            json={"username": "newbie", "password": "password1", "role": "user"},
        ).status_code
        == 403
    )
    client.post("/auth/logout")

    assert (
        client.post(
            "/auth/login", json={"username": "boss", "password": "password1"}
        ).status_code
        == 200
    )
    created = client.post(
        "/admin/users",
        json={"username": "newbie", "password": "password1", "role": "user"},
    )
    assert created.status_code == 200
    assert created.json()["data"]["role"] == "user"
    me = client.get("/auth/me")
    assert me.status_code == 200
    assert me.json()["data"]["user"]["role"] == "admin"


def test_routing_put_affects_policy(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})

    before = client.get("/admin/routing")
    assert before.status_code == 200
    put = client.put(
        "/admin/routing",
        json={
            "policy": {
                "local_first": True,
                "cloud_score_threshold": 99,
                "cues": ["prove"],
            }
        },
    )
    assert put.status_code == 200
    assert put.json()["data"]["policy"]["local_first"] is True

    runtime = client.app.state.runtime
    decision = decide_route(
        "Prove this carefully with analysis",
        runtime.effective,
        route="auto",
    )
    assert decision.chosen == settings.local_backend


def test_host_put_updates_rate_limit(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    res = client.put(
        "/admin/host",
        json={"rate_limit": {"requests_per_minute": 12}},
    )
    assert res.status_code == 200
    assert res.json()["data"]["rate_limit"]["requests_per_minute"] == 12
    assert client.app.state.runtime.effective.rate_limit_per_minute == 12


def test_disabled_user_cannot_login(settings) -> None:
    client, directory = _client(settings)
    user, _ = directory.create_user("ghost", "password1", role="user")
    directory.update_user(user.id, is_active=False)
    denied = client.post(
        "/auth/login", json={"username": "ghost", "password": "password1"}
    )
    assert denied.status_code == 401
