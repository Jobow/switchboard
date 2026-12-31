from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.serve import create_app
from switchboard.status import status_payload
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
    return cfg


def test_status_returns_live_profile_sampling(settings) -> None:
    payload = status_payload(settings, _failing_client())
    assert payload["profiles"]["chat"]["temperature"] == settings.profiles["chat"].temperature
    assert (
        payload["profiles"]["code"]["max_completion_tokens"]
        == settings.profiles["code"].max_completion_tokens
    )


def test_settings_default_to_profile_sampling_until_override(settings) -> None:
    directory = TeamDirectory()
    directory.create_user("ada", "password1", role="user")
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    client = TestClient(app)
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    me = client.get("/auth/me")
    assert me.status_code == 200
    saved = me.json()["data"]["settings"]
    assert saved["sampling_override"] is False
    assert saved["max_completion_tokens"] == 512

    updated = client.put(
        "/auth/settings",
        json={
            "route": "auto",
            "profile": "code",
            "temperature": 0.2,
            "max_completion_tokens": 256,
            "sampling_override": False,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["sampling_override"] is False
    assert updated.json()["data"]["profile"] == "code"

    overridden = client.put(
        "/auth/settings",
        json={
            "route": "auto",
            "profile": "code",
            "temperature": 0.9,
            "max_completion_tokens": 64,
            "sampling_override": True,
        },
    )
    assert overridden.status_code == 200
    assert overridden.json()["data"]["sampling_override"] is True
    assert overridden.json()["data"]["temperature"] == 0.9

    again = client.put(
        "/auth/settings",
        json={
            "route": "auto",
            "profile": "code",
            "temperature": 0.9,
            "max_completion_tokens": 64,
            "sampling_override": True,
        },
    )
    assert again.status_code == 200
    assert again.json()["data"]["max_completion_tokens"] == 64
