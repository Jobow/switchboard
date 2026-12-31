from __future__ import annotations

import os
import uuid

import pytest

from switchboard.directory import UserSettings
from switchboard.maria_store import MariaDirectory, db_config_from_env, open_directory
from switchboard.passwords import CredentialError


def _unique(prefix: str) -> str:
    return f"{prefix}{uuid.uuid4().hex[:10]}"


def _live_config() -> dict | None:
    name = os.environ.get("SWITCHBOARD_DB_NAME", "").strip()
    host = os.environ.get("SWITCHBOARD_DB_HOST", "").strip()
    if not name or not host:
        return None
    try:
        import pymysql

        config = db_config_from_env()
        if config is None:
            return None
        conn = pymysql.connect(**config)
        conn.close()
        return config
    except Exception:
        return None


pytestmark = pytest.mark.skipif(
    _live_config() is None,
    reason="MariaDB is not reachable from this environment",
)


@pytest.fixture
def directory() -> MariaDirectory:
    config = _live_config()
    assert config is not None
    return MariaDirectory(config)


@pytest.fixture
def account(directory: MariaDirectory):
    user, _ = directory.create_user(_unique("pt"), "password1", role="user")
    try:
        yield user
    finally:
        _purge_user(directory, user.id)


def _purge_user(directory: MariaDirectory, user_id: str) -> None:
    with directory._lock, directory._db() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM threads WHERE user_id=%s", (user_id,))
        thread_ids = [row["id"] for row in cur.fetchall()]
        for thread_id in thread_ids:
            cur.execute("DELETE FROM attachments WHERE thread_id=%s", (thread_id,))
            cur.execute("DELETE FROM messages WHERE thread_id=%s", (thread_id,))
        cur.execute("DELETE FROM threads WHERE user_id=%s", (user_id,))
        cur.execute("DELETE FROM user_settings WHERE user_id=%s", (user_id,))
        cur.execute("DELETE FROM sessions WHERE user_id=%s", (user_id,))
        cur.execute("DELETE FROM users WHERE id=%s", (user_id,))


def test_db_config_and_open_directory() -> None:
    assert db_config_from_env() is not None
    opened = open_directory()
    assert opened is not None
    assert opened.ping() is True


def test_ping_and_empty_token(directory: MariaDirectory) -> None:
    assert directory.ping() is True
    assert directory.user_for_token("") is None
    assert directory.user_for_token("missing-token") is None


def test_user_lifecycle_and_settings(directory: MariaDirectory, account) -> None:
    loaded = directory.get_user(account.id)
    assert loaded is not None
    assert loaded.username == account.username
    assert any(row.id == account.id for row in directory.list_users())

    with pytest.raises(CredentialError):
        directory.create_user(account.username, "password1")

    user, token = directory.login(account.username, "password1")
    assert user.id == account.id
    assert token
    assert directory.user_for_token(token) is not None
    sessions = directory.list_sessions(account.id)
    assert sessions
    revoked = directory.revoke_user_sessions(account.id)
    assert revoked >= 1
    assert directory.user_for_token(token) is None

    with pytest.raises(CredentialError):
        directory.login(account.username, "wrong-password")

    settings = directory.settings_for(account.id)
    assert settings.sampling_override is False
    saved = directory.save_settings(
        account.id,
        UserSettings(
            route="unsloth",
            profile="code",
            temperature=0.2,
            max_completion_tokens=64,
            sampling_override=True,
        ),
    )
    assert saved.route == "unsloth"
    assert directory.settings_for(account.id).sampling_override is True

    unchanged = directory.save_settings(account.id, saved)
    assert unchanged.max_completion_tokens == 64
    assert directory.settings_for(account.id).route == "unsloth"

    updated = directory.update_user(account.id, password="password2")
    assert updated.id == account.id
    directory.login(account.username, "password2")
    disabled = directory.update_user(account.id, is_active=False)
    assert disabled.is_active is False
    with pytest.raises(CredentialError):
        directory.login(account.username, "password2")
    directory.update_user(account.id, is_active=True)

    _, session = directory.register(_unique("rg"), "password1")
    registered = directory.user_for_token(session)
    assert registered is not None
    directory.logout(session)
    assert directory.user_for_token(session) is None
    _purge_user(directory, registered.id)


def test_threads_messages_and_attachments(directory: MariaDirectory, account) -> None:
    thread = directory.create_thread(account.id, "Maria thread")
    assert directory.get_thread(account.id, thread.id) is not None
    renamed = directory.rename_thread(account.id, thread.id, "Renamed")
    assert renamed is not None
    assert renamed.title == "Renamed"
    saved = directory.replace_messages(
        account.id,
        thread.id,
        [
            {
                "id": "1000-zzzzzz",
                "role": "user",
                "content": "hello maria",
                "meta": {"route": "ollama"},
            },
            {
                "id": "1000-aaaaaa",
                "role": "assistant",
                "content": "hi",
                "meta": {},
            },
        ],
    )
    assert saved is not None
    loaded = directory.list_messages(account.id, thread.id) or []
    assert [row.role for row in loaded] == ["user", "assistant"]
    assert [row.content for row in loaded] == ["hello maria", "hi"]
    attachment = directory.add_attachment(
        account.id, thread.id, filename="notes.md", excerpt="hello"
    )
    assert attachment is not None
    assert directory.list_threads(account.id)
    assert directory.delete_thread(account.id, thread.id) is True
    assert directory.get_thread(account.id, thread.id) is None
    assert directory.list_messages(account.id, thread.id) is None
    assert directory.add_attachment(account.id, thread.id, filename="x.md", excerpt="x") is None


def test_host_settings_round_trip(directory: MariaDirectory) -> None:
    key = f"pytest_{uuid.uuid4().hex[:12]}"
    try:
        assert directory.get_host_setting(key) is None
        directory.set_host_setting(key, {"ok": True}, updated_by="pytest")
        assert directory.get_host_setting(key) == {"ok": True}
        directory.delete_host_setting(key)
        assert directory.get_host_setting(key) is None
    finally:
        directory.delete_host_setting(key)


def test_unknown_user_errors(directory: MariaDirectory) -> None:
    missing = str(uuid.uuid4())
    assert directory.get_user(missing) is None
    with pytest.raises(CredentialError):
        directory.settings_for(missing)
    with pytest.raises(CredentialError):
        directory.update_user(missing, role="user")
    with pytest.raises(CredentialError):
        directory.list_sessions(missing)
    with pytest.raises(CredentialError):
        directory.revoke_user_sessions(missing)
    with pytest.raises(CredentialError):
        directory.save_settings(missing, UserSettings())
    assert directory.count_admins() >= 1
