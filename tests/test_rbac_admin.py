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


def test_host_put_updates_overflow_knobs_without_replacing_gate(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    gate_before = client.app.state.gate
    res = client.put(
        "/admin/host",
        json={
            "concurrency": {
                "auto_overflow_when_busy": False,
                "auto_overflow_wait_seconds": 5,
            }
        },
    )
    assert res.status_code == 200
    data = res.json()["data"]["concurrency"]
    assert data["auto_overflow_when_busy"] is False
    assert data["auto_overflow_wait_seconds"] == 5
    assert client.app.state.gate is gate_before
    effective = client.app.state.runtime.effective
    assert effective.auto_overflow_when_busy is False
    assert effective.auto_overflow_wait_seconds == 5


def test_host_reset_restores_overflow_defaults(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    client.put(
        "/admin/host",
        json={
            "concurrency": {
                "auto_overflow_when_busy": False,
                "auto_overflow_wait_seconds": 3,
            }
        },
    )
    reset = client.post("/admin/host/reset")
    assert reset.status_code == 200
    data = reset.json()["data"]["concurrency"]
    assert data["auto_overflow_when_busy"] is True
    assert data["auto_overflow_wait_seconds"] == 8
    assert data["local_inflight"] == 4
    assert client.app.state.gate.local_inflight == 4


def test_host_get_includes_live_slot_occupancy_and_ollama_parallel(
    settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_OLLAMA_NUM_PARALLEL", "4")
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    assert client.app.state.gate.try_acquire("ollama") is True
    try:
        res = client.get("/admin/host")
    finally:
        client.app.state.gate.release("ollama")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["concurrency"]["local_inflight"] == 4
    live = data["live"]
    assert live["local_in_use"] == 1
    assert live["cloud_in_use"] == 0
    assert live["ollama_num_parallel"] == 4
    assert live["slots_match_ollama"] is True


def test_host_put_rejects_local_inflight_above_cap(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    res = client.put("/admin/host", json={"concurrency": {"local_inflight": 17}})
    assert res.status_code == 400
    assert client.app.state.gate.local_inflight == 4


def test_host_put_rejects_cloud_inflight_above_cap(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    res = client.put("/admin/host", json={"concurrency": {"cloud_inflight": 17}})
    assert res.status_code == 400
    assert client.app.state.gate.cloud_inflight == 4


def test_host_bootstrap_clamps_overlay_inflight_above_cap(settings) -> None:
    directory = TeamDirectory()
    directory.set_host_setting(
        "host",
        {"concurrency": {"local_inflight": 17, "cloud_inflight": 17}},
    )
    client, _ = _client(settings, directory)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    res = client.get("/admin/host")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["concurrency"]["local_inflight"] == 16
    assert data["concurrency"]["cloud_inflight"] == 16
    assert data["live"]["local_inflight"] == 16
    assert client.app.state.gate.local_inflight == 16


def test_host_put_does_not_persist_live_occupancy(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    current = client.get("/admin/host").json()["data"]
    res = client.put("/admin/host", json=current)
    assert res.status_code == 200
    assert "live" in res.json()["data"]
    stored = directory.get_host_setting("host") or {}
    assert "live" not in stored
    assert "local_in_use" not in (stored.get("concurrency") or {})


def test_host_get_falls_back_when_switchboard_parallel_is_invalid(
    settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_OLLAMA_NUM_PARALLEL", "nope")
    monkeypatch.setenv("OLLAMA_NUM_PARALLEL", "4")
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    live = client.get("/admin/host").json()["data"]["live"]
    assert live["ollama_num_parallel"] == 4
    assert live["slots_match_ollama"] is True


def test_host_put_resizes_local_inflight_without_replacing_gate(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    gate_before = client.app.state.gate
    res = client.put(
        "/admin/host",
        json={"concurrency": {"local_inflight": 2}},
    )
    assert res.status_code == 200
    assert res.json()["data"]["concurrency"]["local_inflight"] == 2
    assert client.app.state.gate is gate_before
    assert client.app.state.gate.local_inflight == 2
    assert client.app.state.runtime.effective.local_inflight == 2


def test_disabled_user_cannot_login(settings) -> None:
    client, directory = _client(settings)
    user, _ = directory.create_user("ghost", "password1", role="user")
    directory.update_user(user.id, is_active=False)
    denied = client.post(
        "/auth/login", json={"username": "ghost", "password": "password1"}
    )
    assert denied.status_code == 401


def test_operator_cannot_write_routing_or_host(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("ops", "password1", role="operator")
    client.post("/auth/login", json={"username": "ops", "password": "password1"})
    assert client.get("/admin/routing").status_code == 200
    assert client.get("/admin/host").status_code == 200
    assert (
        client.put(
            "/admin/routing",
            json={"policy": {"local_first": True}},
        ).status_code
        == 403
    )
    assert client.post("/admin/routing/reset").status_code == 403
    assert (
        client.put(
            "/admin/host",
            json={"rate_limit": {"requests_per_minute": 9}},
        ).status_code
        == 403
    )


def test_last_admin_cannot_be_disabled_or_demoted(settings) -> None:
    client, directory = _client(settings)
    boss, _ = directory.create_user("boss", "password1", role="admin")
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    disabled = client.patch(
        f"/admin/users/{boss.id}",
        json={"is_active": False},
    )
    assert disabled.status_code == 400
    demoted = client.patch(
        f"/admin/users/{boss.id}",
        json={"role": "user"},
    )
    assert demoted.status_code == 400
    still = directory.get_user(boss.id)
    assert still is not None
    assert still.role == "admin"
    assert still.is_active is True


def test_admin_resets_password_and_revokes_sessions(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    member, _ = directory.create_user("member", "password1", role="user")
    member_client, _ = _client(settings, directory)
    login = member_client.post(
        "/auth/login", json={"username": "member", "password": "password1"}
    )
    assert login.status_code == 200
    assert member_client.get("/auth/me").status_code == 200

    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    listed = client.get(f"/admin/users/{member.id}/sessions")
    assert listed.status_code == 200
    assert listed.json()["data"]["count"] >= 1
    assert "token" not in str(listed.json()["data"]).lower()

    reset = client.patch(
        f"/admin/users/{member.id}",
        json={"password": "password2"},
    )
    assert reset.status_code == 200
    revoked = client.delete(f"/admin/users/{member.id}/sessions")
    assert revoked.status_code == 200
    assert member_client.get("/auth/me").status_code == 401
    again = member_client.post(
        "/auth/login", json={"username": "member", "password": "password2"}
    )
    assert again.status_code == 200
    users = client.get("/admin/users").json()["data"]
    row = next(item for item in users if item["id"] == member.id)
    assert row.get("created_at")
    assert row.get("last_login_at")
    assert "session_count" in row


def test_member_metrics_are_scoped_and_ops_see_by_user(settings) -> None:
    client, directory = _client(settings)
    directory.create_user("boss", "password1", role="admin")
    directory.create_user("ada", "password1", role="user")
    directory.create_user("bob", "password1", role="user")

    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    client.post("/route", json={"prompt": "hello from ada"})
    client.post("/auth/logout")

    client.post("/auth/login", json={"username": "bob", "password": "password1"})
    client.post("/route", json={"prompt": "hello from bob"})
    mine = client.get("/metrics")
    assert mine.status_code == 200
    member_metrics = mine.json()["data"]
    assert member_metrics["requests"] == 1
    assert member_metrics["by_user"] == []
    assert "auto_local" in member_metrics
    assert "force_cloud" in member_metrics
    assert "local_latency_p50_ms" in member_metrics
    assert "auto_no_signals" in member_metrics
    assert "cloud_billed_usd" in member_metrics
    assert "kept_local_usd" in member_metrics
    assert member_metrics["local_billed_usd"] == 0.0
    widened = client.get("/metrics", params={"user_id": "not-bob"})
    assert widened.status_code == 200
    assert widened.json()["data"]["requests"] == 1
    assert widened.json()["data"]["by_user"] == []
    client.post("/auth/logout")

    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    host = client.get("/metrics")
    assert host.status_code == 200
    payload = host.json()["data"]
    assert payload["requests"] == 2
    names = {row["username"] for row in payload.get("by_user") or []}
    assert "ada" in names
    assert "bob" in names
    ada_id = next(row["user_id"] for row in payload["by_user"] if row["username"] == "ada")
    drilled = client.get("/metrics", params={"user_id": ada_id})
    assert drilled.json()["data"]["requests"] == 1

    audit = client.get("/admin/audit", params={"limit": 20})
    assert audit.status_code == 200
    events = audit.json()["data"]
    assert any(row.get("username") == "ada" for row in events)
    assert all("prompt" not in row for row in events)
    assert client.get("/admin/status").status_code == 200
