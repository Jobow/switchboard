"""In-memory Switchboard accounts, threads, and attachments.

Production persistence is MariaDB (see maria_store). Tests and the API use this
same shape of operations.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from switchboard.passwords import (
    CredentialError,
    hash_password,
    hash_session_token,
    new_session_token,
    validate_password,
    validate_username,
    verify_password,
)
from switchboard.roles import normalize_role
from switchboard.store import MessageRow, ThreadRow

SESSION_DAYS = 14


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.isoformat()


@dataclass(frozen=True)
class AccountUser:
    id: str
    username: str
    role: str = "user"
    is_active: bool = True
    created_at: str = ""
    last_login_at: str | None = None

    def as_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "username": self.username,
            "role": self.role,
            "is_active": self.is_active,
            "created_at": self.created_at,
            "last_login_at": self.last_login_at,
        }


@dataclass(frozen=True)
class UserSettings:
    route: str = "auto"
    profile: str = "chat"
    temperature: float = 0.4
    max_completion_tokens: int = 128
    sampling_override: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "route": self.route,
            "profile": self.profile,
            "temperature": self.temperature,
            "max_completion_tokens": self.max_completion_tokens,
            "sampling_override": self.sampling_override,
        }


@dataclass(frozen=True)
class AttachmentRow:
    id: str
    thread_id: str
    filename: str
    excerpt: str
    created_at: str
    content_text: str = ""
    sha256: str = ""
    mime: str = ""
    byte_size: int = 0
    chunk_count: int = 0

    def as_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "thread_id": self.thread_id,
            "filename": self.filename,
            "excerpt": self.excerpt,
            "created_at": self.created_at,
            "sha256": self.sha256,
            "mime": self.mime,
            "byte_size": self.byte_size,
            "chunk_count": self.chunk_count,
        }

    def as_detail_dict(self) -> dict[str, object]:
        payload = self.as_dict()
        payload["content_text"] = self.content_text
        return payload


@dataclass(frozen=True)
class DocumentChunkRow:
    id: str
    attachment_id: str
    thread_id: str
    chunk_index: int
    text: str
    token_estimate: int
    embedding: list[float]
    filename: str = ""

    def as_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "attachment_id": self.attachment_id,
            "thread_id": self.thread_id,
            "chunk_index": self.chunk_index,
            "text": self.text,
            "token_estimate": self.token_estimate,
            "embedding": list(self.embedding),
            "filename": self.filename,
        }


@dataclass
class _UserRec:
    id: str
    username: str
    password_hash: str
    settings: UserSettings
    role: str = "user"
    is_active: bool = True
    created_by: str | None = None
    created_at: str = ""
    last_login_at: str | None = None


@dataclass
class _SessionRec:
    token_hash: str
    user_id: str
    expires_at: datetime


class TeamDirectory:
    """Account directory. Thread reads are always scoped to the owner."""

    def __init__(self) -> None:
        self._users: dict[str, _UserRec] = {}
        self._by_name: dict[str, str] = {}
        self._sessions: dict[str, _SessionRec] = {}
        self._threads: dict[str, tuple[str, ThreadRow]] = {}
        self._messages: dict[str, list[MessageRow]] = {}
        self._attachments: dict[str, list[AttachmentRow]] = {}
        self._chunks: dict[str, list[DocumentChunkRow]] = {}
        self._host_settings: dict[str, Any] = {}

    def create_user(
        self,
        username: str,
        password: str,
        *,
        role: str = "user",
        created_by: str | None = None,
        open_session: bool = False,
    ) -> tuple[AccountUser, str | None]:
        clean = validate_username(username)
        secret = validate_password(password)
        role_name = normalize_role(role)
        key = clean.lower()
        if key in self._by_name:
            raise CredentialError("username is already taken")
        user_id = str(uuid.uuid4())
        self._users[user_id] = _UserRec(
            id=user_id,
            username=clean,
            password_hash=hash_password(secret),
            settings=UserSettings(),
            role=role_name,
            is_active=True,
            created_by=created_by,
            created_at=_iso(_now()),
        )
        self._by_name[key] = user_id
        token = self._open_session(user_id) if open_session else None
        return self._account(self._users[user_id]), token

    def register(self, username: str, password: str) -> tuple[AccountUser, str]:
        """Legacy self-serve create (tests). HTTP registration is disabled."""
        user, token = self.create_user(
            username, password, role="user", open_session=True
        )
        assert token is not None
        return user, token

    def login(self, username: str, password: str) -> tuple[AccountUser, str]:
        clean = username.strip()
        rec = self._users.get(self._by_name.get(clean.lower(), ""))
        if rec is None or not verify_password(password, rec.password_hash):
            raise CredentialError("username or password is incorrect")
        if not rec.is_active:
            raise CredentialError("account is disabled")
        rec.last_login_at = _iso(_now())
        token = self._open_session(rec.id)
        return self._account(rec), token

    def ping(self) -> bool:
        """In-memory directory is always reachable."""
        return True

    def user_for_token(self, token: str) -> AccountUser | None:
        if not token:
            return None
        rec = self._sessions.get(hash_session_token(token))
        if rec is None or rec.expires_at <= _now():
            if rec is not None:
                self._sessions.pop(hash_session_token(token), None)
            return None
        user = self._users.get(rec.user_id)
        if user is None or not user.is_active:
            return None
        return self._account(user)

    def get_user(self, user_id: str) -> AccountUser | None:
        rec = self._users.get(user_id)
        if rec is None:
            return None
        return self._account(rec)

    def list_users(self) -> list[AccountUser]:
        rows = [self._account(rec) for rec in self._users.values()]
        return sorted(rows, key=lambda u: u.username.lower())

    def update_user(
        self,
        user_id: str,
        *,
        role: str | None = None,
        is_active: bool | None = None,
        password: str | None = None,
    ) -> AccountUser:
        rec = self._require_user(user_id)
        next_role = normalize_role(role) if role is not None else rec.role
        next_active = rec.is_active if is_active is None else bool(is_active)
        losing_admin = rec.role == "admin" and rec.is_active and (
            (not next_active) or next_role != "admin"
        )
        if losing_admin and self.count_admins() <= 1:
            raise CredentialError("cannot disable or demote the last active admin")
        rec.role = next_role
        rec.is_active = next_active
        if password is not None:
            rec.password_hash = hash_password(validate_password(password))
        return self._account(rec)

    def count_admins(self) -> int:
        return sum(
            1 for rec in self._users.values() if rec.role == "admin" and rec.is_active
        )

    def list_sessions(self, user_id: str) -> list[dict[str, str]]:
        self._require_user(user_id)
        now = _now()
        rows: list[dict[str, str]] = []
        for rec in self._sessions.values():
            if rec.user_id != user_id or rec.expires_at <= now:
                continue
            rows.append({"expires_at": _iso(rec.expires_at)})
        return rows

    def revoke_user_sessions(self, user_id: str) -> int:
        self._require_user(user_id)
        stale = [key for key, rec in self._sessions.items() if rec.user_id == user_id]
        for key in stale:
            self._sessions.pop(key, None)
        return len(stale)

    def logout(self, token: str) -> None:
        if token:
            self._sessions.pop(hash_session_token(token), None)

    def settings_for(self, user_id: str) -> UserSettings:
        rec = self._require_user(user_id)
        return rec.settings

    def save_settings(self, user_id: str, settings: UserSettings) -> UserSettings:
        rec = self._require_user(user_id)
        rec.settings = settings
        return settings

    def get_host_setting(self, key: str) -> Any | None:
        return self._host_settings.get(key)

    def set_host_setting(self, key: str, value: Any, *, updated_by: str | None = None) -> Any:
        self._host_settings[key] = value
        return value

    def delete_host_setting(self, key: str) -> None:
        self._host_settings.pop(key, None)

    def list_threads(self, user_id: str) -> list[ThreadRow]:
        rows = [row for owner, row in self._threads.values() if owner == user_id]
        return sorted(rows, key=lambda row: row.updated_at, reverse=True)

    def create_thread(self, user_id: str, title: str = "New chat") -> ThreadRow:
        self._require_user(user_id)
        now = _iso(_now())
        row = ThreadRow(
            id=str(uuid.uuid4()),
            title=title.strip() or "New chat",
            created_at=now,
            updated_at=now,
        )
        self._threads[row.id] = (user_id, row)
        self._messages[row.id] = []
        return row

    def get_thread(self, user_id: str, thread_id: str) -> ThreadRow | None:
        pair = self._threads.get(thread_id)
        if pair is None or pair[0] != user_id:
            return None
        return pair[1]

    def rename_thread(self, user_id: str, thread_id: str, title: str) -> ThreadRow | None:
        current = self.get_thread(user_id, thread_id)
        if current is None:
            return None
        updated = ThreadRow(
            id=current.id,
            title=title.strip() or "New chat",
            created_at=current.created_at,
            updated_at=_iso(_now()),
            route=current.route,
            summary_text=current.summary_text,
            summary_up_to_seq=current.summary_up_to_seq,
        )
        self._threads[thread_id] = (user_id, updated)
        return updated

    def delete_thread(self, user_id: str, thread_id: str) -> bool:
        if self.get_thread(user_id, thread_id) is None:
            return False
        self._threads.pop(thread_id, None)
        self._messages.pop(thread_id, None)
        self._attachments.pop(thread_id, None)
        self._chunks.pop(thread_id, None)
        return True

    def list_messages(self, user_id: str, thread_id: str) -> list[MessageRow] | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        return list(self._messages.get(thread_id, []))

    def replace_messages(
        self,
        user_id: str,
        thread_id: str,
        messages: list[dict[str, Any]],
    ) -> list[MessageRow] | None:
        current = self.get_thread(user_id, thread_id)
        if current is None:
            return None
        saved: list[MessageRow] = []
        route = current.route
        now = _iso(_now())
        title = current.title
        for item in messages:
            role = str(item.get("role", "user"))
            content = str(item.get("content", ""))
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            if isinstance(meta.get("route"), str) and meta["route"]:
                route = str(meta["route"])
            if role == "user" and title in {"New chat", ""}:
                title = content.strip().splitlines()[0][:80] or "New chat"
            saved.append(
                MessageRow(
                    id=str(item["id"]) if item.get("id") else str(uuid.uuid4()),
                    thread_id=thread_id,
                    role=role,
                    content=content,
                    meta=meta,
                    created_at=now,
                )
            )
        self._messages[thread_id] = saved
        self._threads[thread_id] = (
            user_id,
            ThreadRow(
                id=current.id,
                title=title,
                created_at=current.created_at,
                updated_at=now,
                route=route,
                summary_text=current.summary_text,
                summary_up_to_seq=current.summary_up_to_seq,
            ),
        )
        return saved

    def add_attachment(
        self,
        user_id: str,
        thread_id: str,
        *,
        filename: str,
        excerpt: str,
        content_text: str = "",
        sha256: str = "",
        mime: str = "",
        byte_size: int = 0,
        chunks: list[dict[str, Any]] | None = None,
    ) -> AttachmentRow | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        attachment_id = str(uuid.uuid4())
        chunk_rows: list[DocumentChunkRow] = []
        for item in chunks or []:
            chunk_rows.append(
                DocumentChunkRow(
                    id=str(item.get("id") or uuid.uuid4()),
                    attachment_id=attachment_id,
                    thread_id=thread_id,
                    chunk_index=int(item.get("chunk_index") or 0),
                    text=str(item.get("text") or ""),
                    token_estimate=int(item.get("token_estimate") or 0),
                    embedding=[float(x) for x in (item.get("embedding") or [])],
                    filename=filename,
                )
            )
        row = AttachmentRow(
            id=attachment_id,
            thread_id=thread_id,
            filename=filename,
            excerpt=excerpt,
            created_at=_iso(_now()),
            content_text=content_text,
            sha256=sha256,
            mime=mime,
            byte_size=byte_size,
            chunk_count=len(chunk_rows),
        )
        self._attachments.setdefault(thread_id, []).append(row)
        if chunk_rows:
            self._chunks.setdefault(thread_id, []).extend(chunk_rows)
        return row

    def list_attachments(
        self, user_id: str, thread_id: str
    ) -> list[AttachmentRow] | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        return list(self._attachments.get(thread_id, []))

    def get_attachment(
        self, user_id: str, thread_id: str, attachment_id: str
    ) -> AttachmentRow | None:
        rows = self.list_attachments(user_id, thread_id)
        if rows is None:
            return None
        for row in rows:
            if row.id == attachment_id:
                return row
        return None

    def list_chunks_for_attachments(
        self,
        user_id: str,
        thread_id: str,
        attachment_ids: list[str] | None = None,
    ) -> list[DocumentChunkRow] | None:
        if self.get_thread(user_id, thread_id) is None:
            return None
        wanted = set(attachment_ids) if attachment_ids is not None else None
        rows: list[DocumentChunkRow] = []
        for chunk in self._chunks.get(thread_id, []):
            if wanted is None or chunk.attachment_id in wanted:
                rows.append(chunk)
        rows.sort(key=lambda c: (c.attachment_id, c.chunk_index))
        return rows

    def update_thread_summary(
        self,
        user_id: str,
        thread_id: str,
        *,
        summary_text: str,
        summary_up_to_seq: int,
    ) -> ThreadRow | None:
        current = self.get_thread(user_id, thread_id)
        if current is None:
            return None
        updated = ThreadRow(
            id=current.id,
            title=current.title,
            created_at=current.created_at,
            updated_at=_iso(_now()),
            route=current.route,
            summary_text=summary_text,
            summary_up_to_seq=int(summary_up_to_seq),
        )
        self._threads[thread_id] = (user_id, updated)
        return updated

    def replace_attachment_chunks(
        self,
        user_id: str,
        thread_id: str,
        attachment_id: str,
        chunks: list[dict[str, Any]],
    ) -> AttachmentRow | None:
        current = self.get_attachment(user_id, thread_id, attachment_id)
        if current is None:
            return None
        existing = [
            chunk
            for chunk in self._chunks.get(thread_id, [])
            if chunk.attachment_id != attachment_id
        ]
        chunk_rows: list[DocumentChunkRow] = []
        for item in chunks:
            chunk_rows.append(
                DocumentChunkRow(
                    id=str(item.get("id") or uuid.uuid4()),
                    attachment_id=attachment_id,
                    thread_id=thread_id,
                    chunk_index=int(item.get("chunk_index") or 0),
                    text=str(item.get("text") or ""),
                    token_estimate=int(item.get("token_estimate") or 0),
                    embedding=[float(x) for x in (item.get("embedding") or [])],
                    filename=current.filename,
                )
            )
        self._chunks[thread_id] = existing + chunk_rows
        updated = AttachmentRow(
            id=current.id,
            thread_id=current.thread_id,
            filename=current.filename,
            excerpt=current.excerpt,
            created_at=current.created_at,
            content_text=current.content_text,
            sha256=current.sha256,
            mime=current.mime,
            byte_size=current.byte_size,
            chunk_count=len(chunk_rows),
        )
        rows = self._attachments.get(thread_id, [])
        self._attachments[thread_id] = [
            updated if row.id == attachment_id else row for row in rows
        ]
        return updated

    def _account(self, rec: _UserRec) -> AccountUser:
        return AccountUser(
            id=rec.id,
            username=rec.username,
            role=rec.role,
            is_active=rec.is_active,
            created_at=rec.created_at,
            last_login_at=rec.last_login_at,
        )

    def _open_session(self, user_id: str) -> str:
        token = new_session_token()
        self._sessions[hash_session_token(token)] = _SessionRec(
            token_hash=hash_session_token(token),
            user_id=user_id,
            expires_at=_now() + timedelta(days=SESSION_DAYS),
        )
        return token

    def _require_user(self, user_id: str) -> _UserRec:
        rec = self._users.get(user_id)
        if rec is None:
            raise CredentialError("unknown user")
        return rec
