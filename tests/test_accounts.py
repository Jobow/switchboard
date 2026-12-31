from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.passwords import (
    CredentialError,
    hash_password,
    validate_password,
    validate_username,
    verify_password,
)
from switchboard.serve import create_app
from switchboard.store import ThreadStore
from switchboard.uploads import UploadError, extract_upload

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


def test_password_round_trip() -> None:
    stored = hash_password("password1")
    assert verify_password("password1", stored)
    assert not verify_password("password2", stored)


def test_username_rules() -> None:
    assert validate_username("Ada") == "Ada"
    with pytest.raises(CredentialError):
        validate_username("ab")
    with pytest.raises(CredentialError):
        validate_password("short")


def test_excerpt_rejects_binary_and_keeps_text() -> None:
    extracted = extract_upload("notes.md", b"# hello\n")
    assert extracted.excerpt == "# hello"
    assert extracted.content == "# hello"
    with pytest.raises(UploadError):
        extract_upload("run.exe", b"MZ")
    with pytest.raises(UploadError):
        extract_upload("big.txt", b"a" * (512 * 1024 + 1))


def test_users_cannot_read_each_others_threads(settings) -> None:
    directory = TeamDirectory()
    directory.create_user("ada", "password1")
    directory.create_user("bea", "password2")
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    ada = TestClient(app)
    bea = TestClient(app)
    assert ada.post(
        "/auth/login",
        json={"username": "ada", "password": "password1"},
    ).status_code == 200
    assert bea.post(
        "/auth/login",
        json={"username": "bea", "password": "password2"},
    ).status_code == 200

    created = ada.post("/threads", json={"title": "Ada only"})
    assert created.status_code == 200
    thread_id = created.json()["data"]["id"]

    assert bea.get(f"/threads/{thread_id}").status_code == 404
    assert ada.get(f"/threads/{thread_id}").status_code == 200
    assert all(row["id"] != thread_id for row in bea.get("/threads").json()["data"])


def test_login_rejects_bad_password(settings) -> None:
    directory = TeamDirectory()
    directory.create_user("ada", "password1")
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    client = TestClient(app)
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    client.post("/auth/logout")
    denied = client.post(
        "/auth/login", json={"username": "ada", "password": "wrongpass"}
    )
    assert denied.status_code == 401


def test_attachment_stores_text_and_rejects_type(settings) -> None:
    directory = TeamDirectory()
    directory.create_user("ada", "password1")
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    client = TestClient(app)
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    ok = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("notes.md", b"# hello from file", "text/markdown")},
    )
    assert ok.status_code == 200
    assert "hello from file" in ok.json()["data"]["excerpt"]
    bad = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("run.exe", b"MZ binary", "application/octet-stream")},
    )
    assert bad.status_code == 400
