"""Configurable host upload size limit."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.directory import TeamDirectory
from switchboard.runtime_config import RuntimeConfigStore
from switchboard.serve import create_app
from switchboard.status import status_payload
from switchboard.store import ThreadStore
from switchboard.uploads import (
    DEFAULT_MAX_UPLOAD_BYTES,
    MAX_UPLOAD_BYTES_CAP,
    MIN_UPLOAD_BYTES,
    UploadError,
    extract_upload,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def _failing_client() -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "down"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def _client(settings):
    directory = TeamDirectory()
    directory.create_user("boss", "password1", role="admin")
    directory.create_user("ada", "password1", role="user")
    app = create_app(
        config=settings,
        http_client=_failing_client(),
        store=ThreadStore(settings.sqlite_path),
        directory=directory,
    )
    return TestClient(app), directory


@pytest.fixture
def settings(tmp_path: Path):
    cfg = load_config(SWITCHBOARD_TOML)
    return cfg.__class__(
        **{
            **cfg.__dict__,
            "sqlite_path": str(tmp_path / "app.sqlite"),
            "runs_dir": str(tmp_path / "runs"),
            "audit_dir": str(tmp_path / "audit"),
        }
    )


def test_committed_config_defaults_upload_limit_to_512kb() -> None:
    config = load_config(SWITCHBOARD_TOML)
    assert config.max_upload_bytes == DEFAULT_MAX_UPLOAD_BYTES
    assert DEFAULT_MAX_UPLOAD_BYTES == 512 * 1024


def test_extract_upload_honors_custom_byte_cap() -> None:
    payload = b"hello world"
    extracted = extract_upload("notes.txt", payload, max_upload_bytes=64)
    assert extracted.content == "hello world"
    with pytest.raises(UploadError, match="64"):
        extract_upload("notes.txt", b"x" * 65, max_upload_bytes=64)


def test_runtime_host_updates_upload_limit(settings) -> None:
    store = RuntimeConfigStore(settings)
    assert store.host_document()["uploads"]["max_bytes"] == DEFAULT_MAX_UPLOAD_BYTES
    updated = store.update_host(
        {"uploads": {"max_bytes": 2 * 1024 * 1024}},
        directory=None,
        updated_by=None,
    )
    assert updated["uploads"]["max_bytes"] == 2 * 1024 * 1024
    assert store.effective.max_upload_bytes == 2 * 1024 * 1024
    with pytest.raises(ValueError):
        store.update_host(
            {"uploads": {"max_bytes": MIN_UPLOAD_BYTES - 1}},
            directory=None,
            updated_by=None,
        )
    with pytest.raises(ValueError):
        store.update_host(
            {"uploads": {"max_bytes": MAX_UPLOAD_BYTES_CAP + 1}},
            directory=None,
            updated_by=None,
        )


def test_status_exposes_upload_limit(settings) -> None:
    payload = status_payload(settings, _failing_client())
    assert payload["uploads"]["max_bytes"] == settings.max_upload_bytes


def test_admin_can_raise_upload_limit_and_attach_larger_file(settings) -> None:
    client, _directory = _client(settings)
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    host = client.get("/admin/host")
    assert host.status_code == 200
    assert host.json()["data"]["uploads"]["max_bytes"] == DEFAULT_MAX_UPLOAD_BYTES

    raised = client.put(
        "/admin/host", json={"uploads": {"max_bytes": 1024 * 1024}}
    )
    assert raised.status_code == 200
    assert raised.json()["data"]["uploads"]["max_bytes"] == 1024 * 1024

    status = client.get("/status")
    assert status.json()["data"]["uploads"]["max_bytes"] == 1024 * 1024

    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    oversized_for_default = b"a" * (DEFAULT_MAX_UPLOAD_BYTES + 32)
    ok = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("notes.txt", oversized_for_default, "text/plain")},
    )
    assert ok.status_code == 200

    too_big = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("notes.txt", b"b" * (1024 * 1024 + 8), "text/plain")},
    )
    assert too_big.status_code in {400, 413}
    detail = str(too_big.json().get("detail") or "")
    assert "1024" in detail or "1 MB" in detail or "larger" in detail


def test_default_upload_still_rejects_over_512kb(settings) -> None:
    client, _directory = _client(settings)
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    denied = client.post(
        f"/threads/{thread_id}/attachments",
        files={
            "file": (
                "notes.txt",
                b"a" * (DEFAULT_MAX_UPLOAD_BYTES + 1),
                "text/plain",
            )
        },
    )
    assert denied.status_code in {400, 413}


def test_raise_limit_allows_file_over_one_megabyte(settings) -> None:
    client, _directory = _client(settings)
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    raised = client.put(
        "/admin/host", json={"uploads": {"max_bytes": 2 * 1024 * 1024}}
    )
    assert raised.status_code == 200
    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    ok = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("notes.txt", b"a" * (1536 * 1024), "text/plain")},
    )
    assert ok.status_code == 200


def test_upload_over_app_body_cap_is_rejected(settings) -> None:
    client, _directory = _client(settings)
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    denied = client.post(
        f"/threads/{thread_id}/attachments",
        files={
            "file": (
                "notes.txt",
                b"a" * (MAX_UPLOAD_BYTES_CAP + 512 * 1024),
                "text/plain",
            )
        },
    )
    assert denied.status_code == 413


def test_attachment_upload_is_rate_limited(settings) -> None:
    client, _directory = _client(settings)
    client.post("/auth/login", json={"username": "boss", "password": "password1"})
    limited = client.put("/admin/host", json={"rate_limit": {"requests_per_minute": 1}})
    assert limited.status_code == 200
    client.post("/auth/login", json={"username": "ada", "password": "password1"})
    thread_id = client.post("/threads", json={"title": "files"}).json()["data"]["id"]
    first = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("one.txt", b"hello one", "text/plain")},
    )
    second = client.post(
        f"/threads/{thread_id}/attachments",
        files={"file": ("two.txt", b"hello two", "text/plain")},
    )
    assert first.status_code == 200
    assert second.status_code == 429
