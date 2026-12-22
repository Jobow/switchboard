"""SQLite persistence for team chat threads and messages."""

from __future__ import annotations

import json
import sqlite3
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def recovered_message_order(rows: list[Any]) -> list[Any]:
    """Restore conversation order when timestamps collide.

    Client ids look like ``{millis}-{suffix}``. Same-millisecond pairs are
    ordered user then assistant so a reply stays under its prompt.
    """

    def key(row: Any) -> tuple[int, str, int, str]:
        getter = row.get if hasattr(row, "get") else lambda name: row[name]
        message_id = str(getter("id"))
        head = message_id.split("-", 1)[0]
        millis = int(head) if head.isdigit() else 0
        role_rank = 0 if str(getter("role")) == "user" else 1
        return (millis, str(getter("created_at") or ""), role_rank, message_id)

    return sorted(rows, key=key)


@dataclass(frozen=True)
class ThreadRow:
    id: str
    title: str
    created_at: str
    updated_at: str
    route: str = ""
    summary_text: str = ""
    summary_up_to_seq: int = 0

    def as_dict(self) -> dict[str, str | int]:
        return {
            "id": self.id,
            "title": self.title,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "route": self.route,
            "summary_text": self.summary_text,
            "summary_up_to_seq": self.summary_up_to_seq,
        }


@dataclass(frozen=True)
class MessageRow:
    id: str
    thread_id: str
    role: str
    content: str
    meta: dict[str, Any]
    created_at: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "thread_id": self.thread_id,
            "role": self.role,
            "content": self.content,
            "meta": self.meta,
            "created_at": self.created_at,
        }


class ThreadStore:
    def __init__(self, path: Path | str) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS threads (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    thread_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    meta_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    seq INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY(thread_id) REFERENCES threads(id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_messages_thread
                    ON messages(thread_id, created_at);
                """
            )
            columns = {
                str(row[1]) for row in conn.execute("PRAGMA table_info(messages)")
            }
            if "seq" not in columns:
                conn.execute(
                    "ALTER TABLE messages ADD COLUMN seq INTEGER NOT NULL DEFAULT 0"
                )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_messages_thread_seq "
                "ON messages(thread_id, seq)"
            )
            self._backfill_seq(conn)

    def list_threads(self) -> list[ThreadRow]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, title, created_at, updated_at FROM threads "
                "ORDER BY updated_at DESC"
            ).fetchall()
        return [
            ThreadRow(
                id=row["id"],
                title=row["title"],
                created_at=row["created_at"],
                updated_at=row["updated_at"],
            )
            for row in rows
        ]

    def create_thread(self, title: str = "New chat") -> ThreadRow:
        thread_id = str(uuid.uuid4())
        now = _utc_now()
        clean_title = title.strip() or "New chat"
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO threads (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (thread_id, clean_title, now, now),
            )
        return ThreadRow(
            id=thread_id, title=clean_title, created_at=now, updated_at=now
        )

    def get_thread(self, thread_id: str) -> ThreadRow | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, title, created_at, updated_at FROM threads WHERE id = ?",
                (thread_id,),
            ).fetchone()
        if row is None:
            return None
        return ThreadRow(
            id=row["id"],
            title=row["title"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def rename_thread(self, thread_id: str, title: str) -> ThreadRow | None:
        clean = title.strip() or "New chat"
        now = _utc_now()
        with self._connect() as conn:
            cursor = conn.execute(
                "UPDATE threads SET title = ?, updated_at = ? WHERE id = ?",
                (clean, now, thread_id),
            )
            if cursor.rowcount == 0:
                return None
        return self.get_thread(thread_id)

    def delete_thread(self, thread_id: str) -> bool:
        with self._connect() as conn:
            conn.execute("DELETE FROM messages WHERE thread_id = ?", (thread_id,))
            cursor = conn.execute("DELETE FROM threads WHERE id = ?", (thread_id,))
            return cursor.rowcount > 0

    def list_messages(self, thread_id: str) -> list[MessageRow]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, thread_id, role, content, meta_json, created_at "
                "FROM messages WHERE thread_id = ? ORDER BY seq ASC, created_at ASC",
                (thread_id,),
            ).fetchall()
        out: list[MessageRow] = []
        for row in rows:
            try:
                meta = json.loads(row["meta_json"] or "{}")
            except json.JSONDecodeError:
                meta = {}
            if not isinstance(meta, dict):
                meta = {}
            out.append(
                MessageRow(
                    id=row["id"],
                    thread_id=row["thread_id"],
                    role=row["role"],
                    content=row["content"],
                    meta=meta,
                    created_at=row["created_at"],
                )
            )
        return out

    def add_message(
        self,
        thread_id: str,
        *,
        role: str,
        content: str,
        meta: dict[str, Any] | None = None,
        message_id: str | None = None,
    ) -> MessageRow | None:
        if self.get_thread(thread_id) is None:
            return None
        mid = message_id or str(uuid.uuid4())
        now = _utc_now()
        meta_json = json.dumps(meta or {}, ensure_ascii=False)
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            conn.execute(
                "INSERT INTO messages (id, thread_id, role, content, meta_json, created_at, seq) "
                "VALUES (?, ?, ?, ?, ?, ?, ("
                "SELECT COALESCE(MAX(seq), 0) + 1 FROM messages WHERE thread_id = ?"
                "))",
                (mid, thread_id, role, content, meta_json, now, thread_id),
            )
            conn.execute(
                "UPDATE threads SET updated_at = ? WHERE id = ?",
                (now, thread_id),
            )
            if role == "user":
                thread = conn.execute(
                    "SELECT title FROM threads WHERE id = ?", (thread_id,)
                ).fetchone()
                if thread and thread["title"] in {"New chat", ""}:
                    title = content.strip().splitlines()[0][:80] or "New chat"
                    conn.execute(
                        "UPDATE threads SET title = ? WHERE id = ?",
                        (title, thread_id),
                    )
        return MessageRow(
            id=mid,
            thread_id=thread_id,
            role=role,
            content=content,
            meta=meta or {},
            created_at=now,
        )

    def replace_messages(
        self,
        thread_id: str,
        messages: list[dict[str, Any]],
    ) -> list[MessageRow] | None:
        now = _utc_now()
        with self._connect() as conn:
            exists = conn.execute(
                "SELECT 1 FROM threads WHERE id = ?", (thread_id,)
            ).fetchone()
            if exists is None:
                return None
            conn.execute("DELETE FROM messages WHERE thread_id = ?", (thread_id,))
            saved: list[MessageRow] = []
            for index, item in enumerate(messages, start=1):
                mid = str(item["id"]) if item.get("id") else str(uuid.uuid4())
                role = str(item.get("role", "user"))
                content = str(item.get("content", ""))
                meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
                meta_json = json.dumps(meta, ensure_ascii=False)
                conn.execute(
                    "INSERT INTO messages (id, thread_id, role, content, meta_json, created_at, seq) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (mid, thread_id, role, content, meta_json, now, index),
                )
                saved.append(
                    MessageRow(
                        id=mid,
                        thread_id=thread_id,
                        role=role,
                        content=content,
                        meta=meta or {},
                        created_at=now,
                    )
                )
            conn.execute(
                "UPDATE threads SET updated_at = ? WHERE id = ?",
                (now, thread_id),
            )
            return saved

    def _backfill_seq(self, conn: sqlite3.Connection) -> None:
        threads = conn.execute(
            "SELECT thread_id FROM messages GROUP BY thread_id "
            "HAVING MIN(seq) = 0"
        ).fetchall()
        for thread in threads:
            thread_id = thread["thread_id"]
            rows = conn.execute(
                "SELECT id, role, created_at FROM messages WHERE thread_id = ?",
                (thread_id,),
            ).fetchall()
            for index, row in enumerate(recovered_message_order(list(rows)), start=1):
                conn.execute(
                    "UPDATE messages SET seq = ? WHERE id = ?",
                    (index, row["id"]),
                )
