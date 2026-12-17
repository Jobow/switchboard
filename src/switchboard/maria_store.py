"""Switchboard accounts and threads on WAMP MariaDB."""

from __future__ import annotations

import os
import re
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Iterator

import pymysql
from pymysql.cursors import DictCursor

from switchboard.directory import SESSION_DAYS, AccountUser, AttachmentRow, UserSettings
from switchboard.passwords import (
    CredentialError,
    hash_password,
    hash_session_token,
    new_session_token,
    validate_password,
    validate_username,
    verify_password,
)
from switchboard.store import MessageRow, ThreadRow

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    username VARCHAR(32) NOT NULL,
    username_key VARCHAR(32) NOT NULL UNIQUE,
    password_hash VARCHAR(200) NOT NULL,
    created_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    expires_at VARCHAR(40) NOT NULL,
    INDEX idx_sessions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_settings (
    user_id VARCHAR(36) PRIMARY KEY,
    route VARCHAR(16) NOT NULL,
    profile VARCHAR(16) NOT NULL,
    temperature DOUBLE NOT NULL,
    max_completion_tokens INT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS threads (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    title VARCHAR(200) NOT NULL,
    route VARCHAR(32) NOT NULL DEFAULT '',
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX idx_threads_user (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS messages (
    id VARCHAR(36) PRIMARY KEY,
    thread_id VARCHAR(36) NOT NULL,
    role VARCHAR(16) NOT NULL,
    content MEDIUMTEXT NOT NULL,
    meta_json TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_messages_thread (thread_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attachments (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    thread_id VARCHAR(36) NOT NULL,
    filename VARCHAR(255) NOT NULL,
    excerpt MEDIUMTEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX idx_attachments_thread (thread_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
"""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime | None = None) -> str:
    return (moment or _now()).isoformat()


def db_config_from_env() -> dict[str, Any] | None:
    name = os.environ.get("SWITCHBOARD_DB_NAME", "").strip()
    if not name:
        return None
    return {
        "host": os.environ.get("SWITCHBOARD_DB_HOST", "127.0.0.1").strip() or "127.0.0.1",
        "port": int(os.environ.get("SWITCHBOARD_DB_PORT", "3306")),
        "user": os.environ.get("SWITCHBOARD_DB_USER", "root").strip() or "root",
        "password": os.environ.get("SWITCHBOARD_DB_PASSWORD", ""),
        "database": name,
        "charset": "utf8mb4",
        "cursorclass": DictCursor,
        "autocommit": True,
    }


class MariaDirectory:
    """MariaDB-backed account directory. Methods match TeamDirectory."""

    def __init__(self, config: dict[str, Any]) -> None:
        self._config = config
        self._lock = threading.Lock()
        self._ensure_schema()

    @contextmanager
    def _db(self) -> Iterator[pymysql.Connection]:
        conn = pymysql.connect(**self._config)
        try:
            yield conn
        finally:
            conn.close()

    def _ensure_schema(self) -> None:
        with self._lock, self._db() as conn:
            with conn.cursor() as cur:
                for statement in SCHEMA.split(";"):
                    sql = statement.strip()
                    if sql:
                        cur.execute(sql)

    def register(self, username: str, password: str) -> tuple[AccountUser, str]:
        clean = validate_username(username)
        secret = validate_password(password)
        user_id = str(uuid.uuid4())
        now = _iso()
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id FROM users WHERE username_key = %s",
                (clean.lower(),),
            )
            if cur.fetchone():
                raise CredentialError("username is already taken")
            cur.execute(
                "INSERT INTO users (id, username, username_key, password_hash, created_at) "
                "VALUES (%s, %s, %s, %s, %s)",
                (user_id, clean, clean.lower(), hash_password(secret), now),
            )
            cur.execute(
                "INSERT INTO user_settings (user_id, route, profile, temperature, max_completion_tokens) "
                "VALUES (%s, 'auto', 'chat', 0.4, 128)",
                (user_id,),
            )
        token = self._open_session(user_id)
        return AccountUser(id=user_id, username=clean), token

    def login(self, username: str, password: str) -> tuple[AccountUser, str]:
        clean = username.strip()
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id, username, password_hash FROM users WHERE username_key = %s",
                (clean.lower(),),
            )
            row = cur.fetchone()
        if row is None or not verify_password(password, row["password_hash"]):
            raise CredentialError("username or password is incorrect")
        token = self._open_session(row["id"])
        return AccountUser(id=row["id"], username=row["username"]), token

    def user_for_token(self, token: str) -> AccountUser | None:
        if not token:
            return None
        token_hash = hash_session_token(token)
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT s.user_id, s.expires_at, u.username FROM sessions s "
                "JOIN users u ON u.id = s.user_id WHERE s.token_hash = %s",
                (token_hash,),
            )
            row = cur.fetchone()
            if row is None:
                return None
            if row["expires_at"] <= _iso():
                cur.execute("DELETE FROM sessions WHERE token_hash = %s", (token_hash,))
                return None
        return AccountUser(id=row["user_id"], username=row["username"])

    def logout(self, token: str) -> None:
        if not token:
            return
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "DELETE FROM sessions WHERE token_hash = %s",
                (hash_session_token(token),),
            )

    def settings_for(self, user_id: str) -> UserSettings:
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT route, profile, temperature, max_completion_tokens "
                "FROM user_settings WHERE user_id = %s",
                (user_id,),
            )
            row = cur.fetchone()
        if row is None:
            raise CredentialError("unknown user")
        return UserSettings(
            route=row["route"],
            profile=row["profile"],
            temperature=float(row["temperature"]),
            max_completion_tokens=int(row["max_completion_tokens"]),
        )

    def save_settings(self, user_id: str, settings: UserSettings) -> UserSettings:
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE user_settings SET route=%s, profile=%s, temperature=%s, "
                "max_completion_tokens=%s WHERE user_id=%s",
                (
                    settings.route,
                    settings.profile,
                    settings.temperature,
                    settings.max_completion_tokens,
                    user_id,
                ),
            )
            if cur.rowcount == 0:
                raise CredentialError("unknown user")
        return settings

    def list_threads(self, user_id: str) -> list[ThreadRow]:
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id, title, route, created_at, updated_at FROM threads "
                "WHERE user_id = %s ORDER BY updated_at DESC",
                (user_id,),
            )
            rows = cur.fetchall()
        return [_thread(row) for row in rows]

    def create_thread(self, user_id: str, title: str = "New chat") -> ThreadRow:
        now = _iso()
        row = ThreadRow(
            id=str(uuid.uuid4()),
            title=title.strip() or "New chat",
            created_at=now,
            updated_at=now,
        )
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO threads (id, user_id, title, route, created_at, updated_at) "
                "VALUES (%s, %s, %s, '', %s, %s)",
                (row.id, user_id, row.title, now, now),
            )
        return row

    def get_thread(self, user_id: str, thread_id: str) -> ThreadRow | None:
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id, title, route, created_at, updated_at FROM threads "
                "WHERE id = %s AND user_id = %s",
                (thread_id, user_id),
            )
            row = cur.fetchone()
        return None if row is None else _thread(row)

    def rename_thread(self, user_id: str, thread_id: str, title: str) -> ThreadRow | None:
        clean = title.strip() or "New chat"
        now = _iso()
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE threads SET title=%s, updated_at=%s WHERE id=%s AND user_id=%s",
                (clean, now, thread_id, user_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get_thread(user_id, thread_id)

    def delete_thread(self, user_id: str, thread_id: str) -> bool:
        if self.get_thread(user_id, thread_id) is None:
            return False
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "DELETE FROM attachments WHERE thread_id=%s AND user_id=%s",
                (thread_id, user_id),
            )
            cur.execute("DELETE FROM messages WHERE thread_id=%s", (thread_id,))
            cur.execute(
                "DELETE FROM threads WHERE id=%s AND user_id=%s",
                (thread_id, user_id),
            )
            return cur.rowcount > 0

    def list_messages(self, user_id: str, thread_id: str) -> list[MessageRow] | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "SELECT id, thread_id, role, content, meta_json, created_at "
                "FROM messages WHERE thread_id=%s ORDER BY created_at ASC",
                (thread_id,),
            )
            rows = cur.fetchall()
        return [_message(row) for row in rows]

    def replace_messages(
        self,
        user_id: str,
        thread_id: str,
        messages: list[dict[str, Any]],
    ) -> list[MessageRow] | None:
        current = self.get_thread(user_id, thread_id)
        if current is None:
            return None
        import json

        now = _iso()
        title = current.title
        route = current.route
        saved: list[MessageRow] = []
        with self._lock, self._db() as conn:
            conn.autocommit(False)
            try:
                with conn.cursor() as cur:
                    cur.execute("DELETE FROM messages WHERE thread_id=%s", (thread_id,))
                    for item in messages:
                        role = str(item.get("role", "user"))
                        content = str(item.get("content", ""))
                        meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
                        if isinstance(meta.get("route"), str) and meta["route"]:
                            route = str(meta["route"])
                        if role == "user" and title in {"New chat", ""}:
                            title = content.strip().splitlines()[0][:80] or "New chat"
                        row = MessageRow(
                            id=str(item["id"]) if item.get("id") else str(uuid.uuid4()),
                            thread_id=thread_id,
                            role=role,
                            content=content,
                            meta=meta,
                            created_at=now,
                        )
                        cur.execute(
                            "INSERT INTO messages (id, thread_id, role, content, meta_json, created_at) "
                            "VALUES (%s, %s, %s, %s, %s, %s)",
                            (
                                row.id,
                                thread_id,
                                role,
                                content,
                                json.dumps(meta, ensure_ascii=False),
                                now,
                            ),
                        )
                        saved.append(row)
                    cur.execute(
                        "UPDATE threads SET title=%s, route=%s, updated_at=%s WHERE id=%s AND user_id=%s",
                        (title, route, now, thread_id, user_id),
                    )
                conn.commit()
            except Exception:
                conn.rollback()
                raise
        return saved

    def add_attachment(
        self,
        user_id: str,
        thread_id: str,
        *,
        filename: str,
        excerpt: str,
    ) -> AttachmentRow | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        row = AttachmentRow(
            id=str(uuid.uuid4()),
            thread_id=thread_id,
            filename=filename,
            excerpt=excerpt,
            created_at=_iso(),
        )
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO attachments (id, user_id, thread_id, filename, excerpt, created_at) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (row.id, user_id, thread_id, filename, excerpt, row.created_at),
            )
        return row

    def _open_session(self, user_id: str) -> str:
        token = new_session_token()
        expires = _iso(_now() + timedelta(days=SESSION_DAYS))
        with self._lock, self._db() as conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, %s)",
                (hash_session_token(token), user_id, expires),
            )
        return token


def _thread(row: dict[str, Any]) -> ThreadRow:
    return ThreadRow(
        id=row["id"],
        title=row["title"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        route=row.get("route") or "",
    )


def _message(row: dict[str, Any]) -> MessageRow:
    import json

    try:
        meta = json.loads(row["meta_json"] or "{}")
    except json.JSONDecodeError:
        meta = {}
    if not isinstance(meta, dict):
        meta = {}
    return MessageRow(
        id=row["id"],
        thread_id=row["thread_id"],
        role=row["role"],
        content=row["content"],
        meta=meta,
        created_at=row["created_at"],
    )


def open_directory() -> MariaDirectory | None:
    """Connect when SWITCHBOARD_DB_NAME is set. Returns None when unset."""
    config = db_config_from_env()
    if config is None:
        return None
    server = {key: value for key, value in config.items() if key != "database"}
    database = str(config["database"])
    if not re.fullmatch(r"[A-Za-z0-9_]+", database):
        raise ValueError("SWITCHBOARD_DB_NAME must be letters, numbers, or underscore")
    conn = pymysql.connect(**server)
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"CREATE DATABASE IF NOT EXISTS `{database}` "
                "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
            )
    finally:
        conn.close()
    return MariaDirectory(config)
