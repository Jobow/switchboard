"""HTTP API for routing, health, threads, and metrics. UI lives in Next.js."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import threading
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
from fastapi import Body, Cookie, FastAPI, File, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from switchboard.audit import append_audit, read_audit
from switchboard.auth import token_fingerprint, verify_bearer
from switchboard.config import ALLOWED_PROFILES, MAX_INFLIGHT, SwitchboardConfig, load_config
from switchboard.directory import AccountUser, TeamDirectory, UserSettings
from switchboard.gate import GateFullError, RouteGate
from switchboard.maria_store import MariaDirectory
from switchboard.passwords import CredentialError
from switchboard.metrics import summarize_audit
from switchboard.rate_limit import RateLimiter
from switchboard.messages import last_user_text
from switchboard.roles import ADMIN_ROLES, BEARER_EFFECTIVE_ROLE, OPS_ROLES, normalize_role
from switchboard.router import RouterError, route_prompt, stream_route_prompt
from switchboard.runtime_config import RuntimeConfigStore, bootstrap_admin_from_env
from switchboard.status import probe_unsloth, status_payload
from switchboard.store import ThreadStore
from switchboard.context.assemble import (
    maybe_refresh_thread_summary,
    prepare_document_chunks,
)
from switchboard.uploads import (
    MAX_UPLOAD_BYTES_CAP,
    UPLOAD_BODY_OVERHEAD_BYTES,
    UploadError,
    extract_upload,
    format_upload_limit,
)
from switchboard.clients import ollama as ollama_client

LOGGER = logging.getLogger(__name__)


def _audit_decision_fields(
    *,
    requested_route: str,
    force_cloud: bool,
    score: int | None = None,
    threshold: int | None = None,
    reasons: list[str] | tuple[str, ...] | None = None,
    fallback: bool | None = None,
    fallback_reason: str | None = None,
    escalation_skipped: str | None = None,
) -> dict[str, Any]:
    return {
        "requested_route": requested_route,
        "force_cloud": force_cloud,
        "score": score,
        "threshold": threshold,
        "reasons": list(reasons) if reasons is not None else None,
        "fallback": fallback,
        "fallback_reason": fallback_reason,
        "escalation_skipped": escalation_skipped,
    }


def _explain_reasons(explain: dict[str, Any] | None) -> list[str] | None:
    if not isinstance(explain, dict):
        return None
    raw = explain.get("reasons")
    if not isinstance(raw, list):
        return None
    return [str(item) for item in raw]

UI_ORIGIN_LOCALHOST = "http://localhost:3000"
UI_ORIGIN_LOOPBACK = "http://127.0.0.1:3000"
# Same-origin Next proxy is preferred; keep localhost CORS for direct API calls.
# Private-network Origin (http://192.168.x.x:3000) is allowed via regex below.
CORS_ORIGINS = (UI_ORIGIN_LOOPBACK, UI_ORIGIN_LOCALHOST)
CORS_ORIGIN_REGEX = r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$"
PUBLIC_PATHS = frozenset({"/", "/health", "/ready", "/auth/login", "/auth/register"})
SESSION_COOKIE = "switchboard_session"
ALLOWED_ROUTES = frozenset({"auto", "ollama", "unsloth", "cloud"})
_METRICS_CACHE_TTL_S = 5.0


class ChatMessage(BaseModel):
    role: str
    content: str = ""


class AdminUserCreate(BaseModel):
    username: str
    password: str
    role: str = "user"


class AdminUserPatch(BaseModel):
    role: str | None = None
    is_active: bool | None = None
    password: str | None = None


class RouteRequest(BaseModel):
    prompt: str | None = None
    messages: list[ChatMessage] | None = None
    route: str = "auto"
    profile: str = "chat"
    temperature: float | None = None
    max_completion_tokens: int | None = None
    thread_id: str | None = None
    attachment_ids: list[str] | None = None
    force_cloud: bool = False

    @field_validator("attachment_ids")
    @classmethod
    def limit_attachment_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and len(value) > 50:
            raise ValueError("attachment_ids must contain at most 50 ids")
        return value

    @model_validator(mode="after")
    def require_prompt_or_messages(self) -> RouteRequest:
        if self.profile not in ALLOWED_PROFILES:
            raise ValueError(f"profile must be one of {sorted(ALLOWED_PROFILES)}")
        if self.route not in ALLOWED_ROUTES:
            raise ValueError(f"route must be one of {sorted(ALLOWED_ROUTES)}")
        if self.temperature is not None and not 0 <= self.temperature <= 2:
            raise ValueError("temperature must be between 0 and 2")
        if self.max_completion_tokens is not None and not 1 <= self.max_completion_tokens <= 4096:
            raise ValueError("max_completion_tokens must be from 1 to 4096")
        if self.force_cloud and self.route != "cloud":
            raise ValueError("force_cloud requires route cloud")
        if self.messages:
            return self
        if self.prompt and self.prompt.strip():
            return self
        raise ValueError("prompt or messages is required")


class ThreadCreate(BaseModel):
    title: str = "New chat"


class ThreadRename(BaseModel):
    title: str = Field(min_length=1)


class PersistMessages(BaseModel):
    messages: list[dict[str, Any]]


class AuthBody(BaseModel):
    username: str
    password: str


class SettingsBody(BaseModel):
    route: str = "auto"
    profile: str = "chat"
    temperature: float = 0.4
    max_completion_tokens: int = 512
    sampling_override: bool = False

    @model_validator(mode="after")
    def check_settings(self) -> SettingsBody:
        if self.route not in ALLOWED_ROUTES:
            raise ValueError(f"route must be one of {sorted(ALLOWED_ROUTES)}")
        if self.profile not in ALLOWED_PROFILES:
            raise ValueError(f"profile must be one of {sorted(ALLOWED_PROFILES)}")
        if not 0 <= self.temperature <= 2:
            raise ValueError("temperature must be between 0 and 2")
        if not 1 <= self.max_completion_tokens <= 4096:
            raise ValueError("max_completion_tokens must be from 1 to 4096")
        return self


def _sse(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def create_app(
    *,
    config: SwitchboardConfig | None = None,
    http_client: httpx.Client | None = None,
    store: ThreadStore | None = None,
    directory: TeamDirectory | MariaDirectory | None = None,
) -> FastAPI:
    base_settings = config if config is not None else load_config()
    runtime = RuntimeConfigStore(base_settings)
    if directory is not None:
        runtime.bootstrap_from_directory(directory)
        try:
            bootstrap_admin_from_env(directory)
        except CredentialError:
            LOGGER.exception("bootstrap admin failed")
    root = _repo_root()

    def _resolve_path(raw: str) -> Path:
        path = Path(raw)
        return path if path.is_absolute() else root / path

    def _settings() -> SwitchboardConfig:
        return runtime.effective

    settings = _settings()
    audit_dir = _resolve_path(settings.audit_dir)
    thread_store = store or ThreadStore(_resolve_path(settings.sqlite_path))
    limiter = RateLimiter(requests_per_minute=settings.rate_limit_per_minute)
    login_limiter = RateLimiter(requests_per_minute=settings.rate_limit_per_minute)
    gate = RouteGate(
        local_inflight=settings.local_inflight,
        cloud_inflight=settings.cloud_inflight,
    )

    secrets = tuple(
        secret
        for secret in (base_settings.cloud_api_key, *base_settings.api_tokens)
        if secret
    )
    metrics_cache: dict[str, Any] = {}

    shared_client = http_client
    owns_shared_client = False
    if shared_client is None:
        shared_client = httpx.Client(
            limits=httpx.Limits(
                max_connections=MAX_INFLIGHT * 2 + 8,
                max_keepalive_connections=MAX_INFLIGHT * 2 + 4,
            ),
            timeout=httpx.Timeout(settings.ollama_timeout_s, connect=10.0),
        )
        owns_shared_client = True

    app = FastAPI(
        title="switchboard",
        max_body_size=MAX_UPLOAD_BYTES_CAP + UPLOAD_BODY_OVERHEAD_BYTES,
    )
    app.state.settings = settings
    app.state.runtime = runtime
    app.state.store = thread_store
    app.state.gate = gate
    app.state.http_client = shared_client

    def _on_config_reload(cfg: SwitchboardConfig) -> None:
        nonlocal limiter, login_limiter, gate
        limiter = RateLimiter(requests_per_minute=cfg.rate_limit_per_minute)
        login_limiter = RateLimiter(requests_per_minute=cfg.rate_limit_per_minute)
        gate.resize(
            local_inflight=cfg.local_inflight,
            cloud_inflight=cfg.cloud_inflight,
        )
        app.state.settings = cfg
        app.state.gate = gate

    def _parse_parallel(raw: str | None) -> int | None:
        if raw is None:
            return None
        text = raw.strip()
        if not text:
            return None
        try:
            value = int(text)
        except ValueError:
            return None
        return value if value >= 1 else None

    def _ollama_num_parallel() -> int | None:
        primary = _parse_parallel(os.environ.get("SWITCHBOARD_OLLAMA_NUM_PARALLEL"))
        if primary is not None:
            return primary
        return _parse_parallel(os.environ.get("OLLAMA_NUM_PARALLEL"))

    def _host_admin_document() -> dict[str, Any]:
        doc = runtime.host_document()
        live_gate: RouteGate = app.state.gate
        occupancy = live_gate.occupancy()
        parallel = _ollama_num_parallel()
        local_slots = int(occupancy["local_inflight"])
        live = {
            **occupancy,
            "ollama_num_parallel": parallel,
            "slots_match_ollama": parallel is not None and parallel == local_slots,
        }
        return {**doc, "live": live}

    runtime.subscribe(_on_config_reload)

    @app.on_event("shutdown")
    def _shutdown_client() -> None:
        if owns_shared_client:
            shared_client.close()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(CORS_ORIGINS),
        allow_origin_regex=CORS_ORIGIN_REGEX,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "Authorization"],
    )

    @app.middleware("http")
    async def auth_middleware(request: Request, call_next):  # type: ignore[no-untyped-def]
        path = request.url.path
        if request.method == "OPTIONS" or path in PUBLIC_PATHS:
            return await call_next(request)
        token = ""
        user_id = ""
        username = ""
        account_role = ""
        session_token = request.cookies.get(SESSION_COOKIE, "")
        if directory is not None and session_token:
            account = await asyncio.to_thread(directory.user_for_token, session_token)
            if account is not None:
                user_id = account.id
                username = account.username
                token = f"user:{account.username}"
                account_role = account.role
        live = _settings()
        if not user_id and live.auth_enabled:
            matched = verify_bearer(
                request.headers.get("Authorization"), live.api_tokens
            )
            if matched is None:
                return Response(
                    content=json.dumps(
                        {"success": False, "data": None, "error": "unauthorized"}
                    ),
                    status_code=401,
                    media_type="application/json",
                )
            token = matched
            username = "api"
            account_role = BEARER_EFFECTIVE_ROLE
        elif not live.auth_enabled and not user_id:
            token = ""
        request.state.user_id = user_id
        request.state.username = username
        request.state.api_token = token
        request.state.token_fp = token_fingerprint(token) if token else ""
        request.state.role = account_role
        return await call_next(request)

    def _require_route_budget(request: Request) -> None:
        key = getattr(request.state, "token_fp", None) or request.client.host or "anon"
        if not limiter.allow(key):
            raise HTTPException(status_code=429, detail="rate limit exceeded")

    @app.get("/")
    async def root() -> dict[str, str]:
        return {
            "service": "switchboard",
            "ui": UI_ORIGIN_LOOPBACK,
        }

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    async def ready() -> JSONResponse:
        live = _settings()
        detail: dict[str, Any] = {
            "ollama": False,
            "unsloth": False,
            "database": directory is None,
        }
        try:
            await asyncio.to_thread(
                ollama_client.list_models,
                shared_client,
                base_url=live.ollama_base_url,
                timeout=float(live.status_timeout_s),
            )
            detail["ollama"] = True
        except Exception as exc:
            detail["ollama_error"] = str(exc)
        unsloth_up, unsloth_detail = await asyncio.to_thread(
            probe_unsloth, shared_client, live
        )
        detail["unsloth"] = unsloth_up
        if not unsloth_up:
            detail["unsloth_error"] = unsloth_detail
        if directory is not None:
            try:
                await asyncio.to_thread(directory.ping)
                detail["database"] = True
            except Exception as exc:
                detail["database"] = False
                detail["database_error"] = str(exc)
        else:
            detail["database"] = True
        local_up = bool(detail.get("ollama")) or bool(detail.get("unsloth"))
        ok = local_up and bool(detail.get("database"))
        return JSONResponse(
            {"status": "ready" if ok else "not_ready", "detail": detail},
            status_code=200 if ok else 503,
        )

    @app.get("/status")
    def status() -> dict[str, Any]:
        payload = status_payload(_settings(), shared_client)
        return {"success": True, "data": payload, "error": None}

    def _audit_actor(request: Request) -> tuple[str, str]:
        user_id = str(getattr(request.state, "user_id", "") or "")
        username = str(getattr(request.state, "username", "") or "")
        return user_id, username

    def _metrics_scope(request: Request, user_id: str | None) -> str | None:
        role = str(getattr(request.state, "role", "") or "")
        actor = str(getattr(request.state, "user_id", "") or "")
        if role in OPS_ROLES:
            wanted = (user_id or "").strip()
            return wanted or None
        return actor or None

    @app.get("/metrics")
    def metrics(request: Request, user_id: str | None = None) -> dict[str, Any]:
        scope_user = _metrics_scope(request, user_id)
        cache_key = scope_user or "host"
        now = time.monotonic()
        cached = metrics_cache.get(cache_key)
        if (
            isinstance(cached, dict)
            and cached.get("data") is not None
            and (now - float(cached.get("at") or 0)) < _METRICS_CACHE_TTL_S
        ):
            data = cached["data"]
        else:
            live = _settings()
            data = summarize_audit(
                audit_dir,
                user_id=scope_user,
                pricing_currency=live.pricing_currency,
                cloud_input_per_million=live.cloud_input_per_million,
                cloud_output_per_million=live.cloud_output_per_million,
                local_input_per_million=live.local_input_per_million,
                local_output_per_million=live.local_output_per_million,
            )
            metrics_cache[cache_key] = {"data": data, "at": now}
        return {
            "success": True,
            "data": data,
            "error": None,
        }

    def _require_directory() -> TeamDirectory:
        if directory is None:
            raise HTTPException(status_code=503, detail="account directory is not configured")
        return directory

    def _session_body(accounts: TeamDirectory | MariaDirectory, user: AccountUser) -> dict[str, Any]:
        return {
            "success": True,
            "data": {
                "user": user.as_dict(),
                "settings": accounts.settings_for(user.id).as_dict(),
            },
            "error": None,
        }

    def _require_roles(request: Request, allowed: frozenset[str]) -> str:
        role = str(getattr(request.state, "role", "") or "")
        if not role or role not in allowed:
            raise HTTPException(status_code=403, detail="forbidden")
        return role

    def _with_cookie(payload: dict[str, Any], token: str) -> Response:
        response = Response(
            content=json.dumps(payload),
            media_type="application/json",
        )
        response.set_cookie(
            SESSION_COOKIE,
            token,
            httponly=True,
            samesite="lax",
            max_age=14 * 24 * 3600,
            path="/",
        )
        return response

    @app.post("/auth/register")
    def register(_body: AuthBody) -> JSONResponse:
        return JSONResponse(
            {
                "success": False,
                "data": None,
                "error": "registration_disabled",
            },
            status_code=403,
        )

    @app.post("/auth/login")
    def login(body: AuthBody, request: Request) -> Response:
        client_host = request.client.host if request.client else "anon"
        if not login_limiter.allow(f"login:{client_host}"):
            raise HTTPException(status_code=429, detail="rate limit exceeded")
        accounts = _require_directory()
        try:
            user, token = accounts.login(body.username, body.password)
        except CredentialError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        return _with_cookie(_session_body(accounts, user), token)

    @app.post("/auth/logout")
    def logout(
        response: Response,
        switchboard_session: str | None = Cookie(default=None),
    ) -> dict[str, Any]:
        if directory is not None and switchboard_session:
            directory.logout(switchboard_session)
        response.delete_cookie(SESSION_COOKIE, path="/")
        return {"success": True, "data": {"signed_out": True}, "error": None}

    @app.get("/auth/me")
    def me(request: Request) -> dict[str, Any]:
        accounts = _require_directory()
        user_id = getattr(request.state, "user_id", "")
        if not user_id:
            raise HTTPException(status_code=401, detail="unauthorized")
        token = request.cookies.get(SESSION_COOKIE, "")
        user = accounts.user_for_token(token)
        if user is None:
            raise HTTPException(status_code=401, detail="unauthorized")
        return _session_body(accounts, user)

    @app.put("/auth/settings")
    def put_settings(body: SettingsBody, request: Request) -> dict[str, Any]:
        accounts = _require_directory()
        user_id = getattr(request.state, "user_id", "")
        if not user_id:
            raise HTTPException(status_code=401, detail="unauthorized")
        try:
            saved = accounts.save_settings(
                user_id,
                UserSettings(
                    route=body.route,
                    profile=body.profile,
                    temperature=body.temperature,
                    max_completion_tokens=body.max_completion_tokens,
                    sampling_override=body.sampling_override,
                ),
            )
        except CredentialError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        return {"success": True, "data": saved.as_dict(), "error": None}

    def _owner(request: Request) -> str:
        owner = str(getattr(request.state, "user_id", "") or "")
        if directory is not None and not owner:
            raise HTTPException(status_code=401, detail="sign in required")
        return owner

    @app.get("/threads")
    def list_threads(request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            rows = [row.as_dict() for row in directory.list_threads(owner)]
        else:
            rows = [row.as_dict() for row in thread_store.list_threads()]
        return {"success": True, "data": rows, "error": None}

    @app.post("/threads")
    def create_thread(body: ThreadCreate, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            row = directory.create_thread(owner, body.title)
        else:
            row = thread_store.create_thread(body.title)
        return {"success": True, "data": row.as_dict(), "error": None}

    @app.get("/threads/{thread_id}")
    def get_thread(thread_id: str, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            thread = directory.get_thread(owner, thread_id)
            messages = (
                None
                if thread is None
                else directory.list_messages(owner, thread_id)
            )
        else:
            thread = thread_store.get_thread(thread_id)
            messages = None if thread is None else thread_store.list_messages(thread_id)
        if thread is None or messages is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {
            "success": True,
            "data": {
                "thread": thread.as_dict(),
                "messages": [row.as_dict() for row in messages],
            },
            "error": None,
        }

    @app.patch("/threads/{thread_id}")
    def rename_thread(thread_id: str, body: ThreadRename, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            row = directory.rename_thread(owner, thread_id, body.title)
        else:
            row = thread_store.rename_thread(thread_id, body.title)
        if row is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {"success": True, "data": row.as_dict(), "error": None}

    @app.delete("/threads/{thread_id}")
    def delete_thread(thread_id: str, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            removed = directory.delete_thread(owner, thread_id)
        else:
            removed = thread_store.delete_thread(thread_id)
        if not removed:
            raise HTTPException(status_code=404, detail="thread not found")
        return {"success": True, "data": {"id": thread_id}, "error": None}

    @app.put("/threads/{thread_id}/messages")
    def put_messages(thread_id: str, body: PersistMessages, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if owner and directory is not None:
            saved = directory.replace_messages(owner, thread_id, body.messages)
        else:
            saved = thread_store.replace_messages(thread_id, body.messages)
        if saved is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {
            "success": True,
            "data": [row.as_dict() for row in saved],
            "error": None,
        }

    @app.post("/threads/{thread_id}/attachments")
    async def upload_attachment(
        thread_id: str,
        request: Request,
        file: UploadFile = File(...),
    ) -> dict[str, Any]:
        owner = _owner(request)
        if not owner or directory is None:
            raise HTTPException(status_code=401, detail="sign in to attach files")
        _require_route_budget(request)
        live = _settings()
        declared = request.headers.get("content-length")
        if declared:
            try:
                declared_bytes = int(declared)
            except ValueError:
                declared_bytes = -1
            if declared_bytes > int(live.max_upload_bytes) + UPLOAD_BODY_OVERHEAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=(
                        "file is larger than "
                        f"{format_upload_limit(live.max_upload_bytes)}"
                    ),
                )
        if file.size is not None and file.size > int(live.max_upload_bytes):
            raise HTTPException(
                status_code=413,
                detail=(
                    "file is larger than "
                    f"{format_upload_limit(live.max_upload_bytes)}"
                ),
            )
        data = await file.read(int(live.max_upload_bytes) + 1)
        try:
            extracted = extract_upload(
                file.filename or "",
                data,
                preview_chars=live.context.preview_chars,
                max_content_chars=live.context.max_content_chars,
                max_upload_bytes=live.max_upload_bytes,
            )
        except UploadError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        def _index_and_store():
            chunks = prepare_document_chunks(
                shared_client, config=live, content=extracted.content
            )
            return directory.add_attachment(
                owner,
                thread_id,
                filename=file.filename or "upload.txt",
                excerpt=extracted.excerpt,
                content_text=extracted.content,
                sha256=extracted.sha256,
                mime=extracted.mime,
                byte_size=extracted.byte_size,
                chunks=chunks,
            )

        row = await asyncio.to_thread(_index_and_store)
        if row is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {"success": True, "data": row.as_dict(), "error": None}

    @app.get("/threads/{thread_id}/attachments")
    def list_attachments(thread_id: str, request: Request) -> dict[str, Any]:
        owner = _owner(request)
        if not owner or directory is None:
            raise HTTPException(status_code=401, detail="sign in to list attachments")
        rows = directory.list_attachments(owner, thread_id)
        if rows is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {
            "success": True,
            "data": [row.as_dict() for row in rows],
            "error": None,
        }

    @app.get("/threads/{thread_id}/attachments/{attachment_id}")
    def get_attachment(
        thread_id: str, attachment_id: str, request: Request
    ) -> dict[str, Any]:
        owner = _owner(request)
        if not owner or directory is None:
            raise HTTPException(status_code=401, detail="sign in to read attachments")
        row = directory.get_attachment(owner, thread_id, attachment_id)
        if row is None:
            raise HTTPException(status_code=404, detail="attachment not found")
        return {"success": True, "data": row.as_detail_dict(), "error": None}

    def _audit_prompt(body: RouteRequest) -> str | None:
        if body.prompt and body.prompt.strip():
            return body.prompt
        if body.messages:
            return last_user_text([item.model_dump() for item in body.messages]) or None
        return None

    def _attachment_ids(body: RouteRequest) -> list[str] | None:
        if body.attachment_ids:
            return [str(item) for item in body.attachment_ids if str(item).strip()]
        return None

    @app.post("/route")
    def route(
        body: RouteRequest,
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _ = authorization
        _require_route_budget(request)
        started = time.perf_counter()
        token_fp = getattr(request.state, "token_fp", "")
        actor_id, actor_name = _audit_actor(request)
        audit_prompt = _audit_prompt(body)
        try:
            live = _settings()
            result = route_prompt(
                body.prompt,
                route=body.route,
                profile=body.profile,
                temperature=body.temperature,
                max_completion_tokens=body.max_completion_tokens,
                messages=(
                    [item.model_dump() for item in body.messages]
                    if body.messages
                    else None
                ),
                config=live,
                http_client=shared_client,
                gate=app.state.gate,
                directory=directory,
                user_id=actor_id or None,
                thread_id=body.thread_id,
                attachment_ids=_attachment_ids(body),
            )
        except GateFullError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except (RouterError, ValueError) as exc:
            append_audit(
                audit_dir=audit_dir,
                event="route",
                token_fp=token_fp,
                route=body.route,
                success=False,
                error=str(exc),
                prompt=audit_prompt,
                log_prompts=_settings().audit_log_prompts,
                secrets=secrets,
                latency_ms=(time.perf_counter() - started) * 1000,
                user_id=actor_id,
                username=actor_name,
                **_audit_decision_fields(
                    requested_route=body.route,
                    force_cloud=body.force_cloud,
                ),
            )
            return {"success": False, "data": None, "error": str(exc)}
        append_audit(
            audit_dir=audit_dir,
            event="route",
            token_fp=token_fp,
            route=result.route,
            model=result.model,
            success=True,
            prompt=audit_prompt,
            log_prompts=_settings().audit_log_prompts,
            secrets=secrets,
            latency_ms=result.latency_ms,
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
            user_id=actor_id,
            username=actor_name,
            **_audit_decision_fields(
                requested_route=body.route,
                force_cloud=body.force_cloud,
                score=result.score,
                threshold=result.threshold,
                reasons=result.reasons,
                fallback=result.fallback,
                fallback_reason=result.fallback_reason,
                escalation_skipped=result.escalation_skipped,
            ),
        )
        payload = result.as_dict()
        payload["profile"] = body.profile
        return {"success": True, "data": payload, "error": None}

    @app.post("/route/stream")
    def route_stream(body: RouteRequest, request: Request) -> StreamingResponse:
        _require_route_budget(request)
        token_fp = getattr(request.state, "token_fp", "")
        actor_id, actor_name = _audit_actor(request)
        raw_messages = (
            [item.model_dump() for item in body.messages]
            if body.messages
            else [{"role": "user", "content": body.prompt or ""}]
        )
        audit_prompt = _audit_prompt(body)
        started = time.perf_counter()

        async def event_source():
            final_route = body.route
            final_model = ""
            prompt_tokens = 0
            completion_tokens = 0
            success = False
            error_message = ""
            stream = None
            decision_score: int | None = None
            decision_threshold: int | None = None
            decision_reasons: list[str] | None = None
            decision_fallback: bool | None = None
            decision_fallback_reason: str | None = None
            decision_skipped: str | None = None
            # Iterate the sync router on a worker thread so next()/Ollama waits
            # do not block the event loop (SSE heartbeats must flush promptly).
            loop = asyncio.get_running_loop()
            queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
            cancel = threading.Event()

            def produce() -> None:
                local_stream = None
                try:
                    local_stream = stream_route_prompt(
                        raw_messages,
                        route=body.route,
                        profile=body.profile,
                        temperature=body.temperature,
                        max_completion_tokens=body.max_completion_tokens,
                        config=_settings(),
                        http_client=shared_client,
                        gate=app.state.gate,
                        should_cancel=cancel.is_set,
                        directory=directory,
                        user_id=actor_id or None,
                        thread_id=body.thread_id,
                        attachment_ids=_attachment_ids(body),
                    )
                    for event in local_stream:
                        if cancel.is_set():
                            break
                        asyncio.run_coroutine_threadsafe(
                            queue.put(("event", event)),
                            loop,
                        ).result(timeout=120)
                    asyncio.run_coroutine_threadsafe(
                        queue.put(("end", None)),
                        loop,
                    ).result(timeout=30)
                except Exception as exc:  # noqa: BLE001 — surface on SSE
                    asyncio.run_coroutine_threadsafe(
                        queue.put(("error", exc)),
                        loop,
                    ).result(timeout=30)
                finally:
                    if local_stream is not None:
                        close = getattr(local_stream, "close", None)
                        if callable(close):
                            try:
                                close()
                            except Exception:
                                pass

            worker = threading.Thread(target=produce, name="route-stream", daemon=True)
            worker.start()
            try:
                while True:
                    if await request.is_disconnected():
                        cancel.set()
                        error_message = "client disconnected"
                        break
                    try:
                        kind, value = await asyncio.wait_for(queue.get(), timeout=1.0)
                    except asyncio.TimeoutError:
                        continue
                    if kind == "end":
                        break
                    if kind == "error":
                        exc = value
                        if isinstance(exc, GateFullError):
                            error_message = str(exc)
                        else:
                            error_message = str(exc)
                        yield _sse({"type": "error", "message": error_message})
                        break
                    event = value
                    if event.get("type") in {"status", "meta", "done"}:
                        explain = event.get("explain")
                        if isinstance(explain, dict):
                            if isinstance(explain.get("score"), int):
                                decision_score = explain["score"]
                            if isinstance(explain.get("threshold"), int):
                                decision_threshold = explain["threshold"]
                            reasons = _explain_reasons(explain)
                            if reasons is not None:
                                decision_reasons = reasons
                            skipped = explain.get("escalation_skipped")
                            if skipped:
                                decision_skipped = str(skipped)
                            if explain.get("fallback_reason"):
                                decision_fallback_reason = str(explain["fallback_reason"])
                        if "fallback" in event:
                            decision_fallback = bool(event.get("fallback"))
                        elif isinstance(explain, dict) and "fallback" in explain:
                            decision_fallback = bool(explain.get("fallback"))
                        if event.get("fallback_reason"):
                            decision_fallback_reason = str(event.get("fallback_reason"))
                        if event.get("escalation_skipped"):
                            decision_skipped = str(event.get("escalation_skipped"))
                        attempted = str(event.get("route") or "").strip()
                        if attempted in {"ollama", "unsloth", "cloud"}:
                            final_route = attempted
                        if event.get("model"):
                            final_model = str(event.get("model") or final_model)
                    if event.get("type") == "done":
                        success = True
                        final_route = str(event.get("route") or final_route)
                        final_model = str(event.get("model") or "")
                        prompt_tokens = int(event.get("prompt_tokens") or 0)
                        completion_tokens = int(event.get("completion_tokens") or 0)
                    elif event.get("type") == "error":
                        error_message = str(event.get("message") or "error")
                    if event.get("type") == "meta":
                        event = {**event, "profile": body.profile}
                        final_route = str(event.get("route") or final_route)
                    yield _sse(event)
                    await asyncio.sleep(0)
            finally:
                cancel.set()
                stream = None
                if (
                    success
                    and directory is not None
                    and actor_id
                    and body.thread_id
                ):
                    try:
                        live = _settings()

                        def _summarize(prompt: str) -> str:
                            result = ollama_client.chat(
                                shared_client,
                                base_url=live.ollama_base_url,
                                model=live.ollama_model,
                                prompt=prompt,
                                timeout=min(30.0, float(live.ollama_timeout_s)),
                                max_completion_tokens=192,
                                system_prompt=(
                                    "Summarize the conversation briefly. "
                                    "Keep facts and open questions only."
                                ),
                            )
                            return result.response

                        maybe_refresh_thread_summary(
                            directory=directory,
                            user_id=actor_id,
                            thread_id=body.thread_id,
                            config=live,
                            summarize=_summarize,
                        )
                    except Exception:  # noqa: BLE001 — summary is best-effort
                        LOGGER.exception("thread summary refresh failed")
                append_audit(
                    audit_dir=audit_dir,
                    event="route_stream",
                    token_fp=token_fp,
                    route=final_route,
                    model=final_model,
                    success=success,
                    error=error_message,
                    prompt=audit_prompt,
                    log_prompts=_settings().audit_log_prompts,
                    secrets=secrets,
                    latency_ms=(time.perf_counter() - started) * 1000,
                    prompt_tokens=prompt_tokens or None,
                    completion_tokens=completion_tokens or None,
                    user_id=actor_id,
                    username=actor_name,
                    **_audit_decision_fields(
                        requested_route=body.route,
                        force_cloud=body.force_cloud,
                        score=decision_score,
                        threshold=decision_threshold,
                        reasons=decision_reasons,
                        fallback=decision_fallback,
                        fallback_reason=decision_fallback_reason,
                        escalation_skipped=decision_skipped,
                    ),
                )

        return StreamingResponse(
            event_source(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.get("/admin/users")
    def admin_list_users(request: Request) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        accounts = _require_directory()
        rows = []
        for user in accounts.list_users():
            item = dict(user.as_dict())
            item["session_count"] = len(accounts.list_sessions(user.id))
            rows.append(item)
        return {
            "success": True,
            "data": rows,
            "error": None,
        }

    @app.post("/admin/users")
    def admin_create_user(payload: AdminUserCreate, request: Request) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        accounts = _require_directory()
        try:
            user, _ = accounts.create_user(
                payload.username,
                payload.password,
                role=payload.role,
                created_by=str(getattr(request.state, "user_id", "") or None),
            )
        except (CredentialError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_user_create",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=user.username,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": user.as_dict(), "error": None}

    def _guard_last_admin(
        accounts: TeamDirectory | MariaDirectory,
        user_id: str,
        *,
        role: str | None,
        is_active: bool | None,
    ) -> None:
        current = accounts.get_user(user_id)
        if current is None:
            raise HTTPException(status_code=400, detail="unknown user")
        losing_admin = current.role == "admin" and current.is_active and (
            (is_active is False) or (role is not None and role != "admin")
        )
        if losing_admin and accounts.count_admins() <= 1:
            raise HTTPException(
                status_code=400,
                detail="cannot disable or demote the last active admin",
            )

    @app.patch("/admin/users/{user_id}")
    def admin_patch_user(
        user_id: str, payload: AdminUserPatch, request: Request
    ) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        accounts = _require_directory()
        if payload.role is not None:
            try:
                normalize_role(payload.role)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
        _guard_last_admin(
            accounts, user_id, role=payload.role, is_active=payload.is_active
        )
        try:
            user = accounts.update_user(
                user_id,
                role=payload.role,
                is_active=payload.is_active,
                password=payload.password,
            )
        except (CredentialError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if payload.password is not None or payload.is_active is False:
            accounts.revoke_user_sessions(user_id)
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_user_patch",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=user_id,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": user.as_dict(), "error": None}

    @app.get("/admin/users/{user_id}/sessions")
    def admin_list_sessions(user_id: str, request: Request) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        accounts = _require_directory()
        try:
            rows = accounts.list_sessions(user_id)
        except CredentialError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {
            "success": True,
            "data": {"count": len(rows), "sessions": rows},
            "error": None,
        }

    @app.delete("/admin/users/{user_id}/sessions")
    def admin_revoke_sessions(user_id: str, request: Request) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        accounts = _require_directory()
        try:
            revoked = accounts.revoke_user_sessions(user_id)
        except CredentialError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_sessions_revoke",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=user_id,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": {"revoked": revoked}, "error": None}

    @app.get("/admin/routing")
    def admin_get_routing(request: Request) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        return {"success": True, "data": runtime.routing_document(), "error": None}

    @app.put("/admin/routing")
    def admin_put_routing(
        request: Request, payload: dict[str, Any] = Body(...)
    ) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        try:
            data = runtime.update_routing(
                payload,
                directory=directory,
                updated_by=str(getattr(request.state, "user_id", "") or None),
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_routing_put",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=None,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": data, "error": None}

    @app.post("/admin/routing/reset")
    def admin_reset_routing(request: Request) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        data = runtime.reset_routing(
            directory=directory,
            updated_by=str(getattr(request.state, "user_id", "") or None),
        )
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_routing_reset",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=None,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": data, "error": None}

    @app.get("/admin/host")
    def admin_get_host(request: Request) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        return {"success": True, "data": _host_admin_document(), "error": None}

    @app.put("/admin/host")
    def admin_put_host(
        request: Request, payload: dict[str, Any] = Body(...)
    ) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        try:
            runtime.update_host(
                payload,
                directory=directory,
                updated_by=str(getattr(request.state, "user_id", "") or None),
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        data = _host_admin_document()
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_host_put",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=None,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": data, "error": None}

    @app.post("/admin/host/reset")
    def admin_reset_host(request: Request) -> dict[str, Any]:
        _require_roles(request, ADMIN_ROLES)
        runtime.reset_host(
            directory=directory,
            updated_by=str(getattr(request.state, "user_id", "") or None),
        )
        data = _host_admin_document()
        actor_id, actor_name = _audit_actor(request)
        append_audit(
            audit_dir=audit_dir,
            event="admin_host_reset",
            token_fp=getattr(request.state, "token_fp", ""),
            route="admin",
            success=True,
            prompt=None,
            log_prompts=False,
            secrets=secrets,
            user_id=actor_id,
            username=actor_name,
        )
        return {"success": True, "data": data, "error": None}

    @app.get("/admin/status")
    def admin_status(request: Request) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        payload = status_payload(_settings(), shared_client)
        return {"success": True, "data": payload, "error": None}

    @app.get("/admin/audit")
    def admin_audit(
        request: Request,
        limit: int = 100,
        event: str | None = None,
        user_id: str | None = None,
    ) -> dict[str, Any]:
        _require_roles(request, OPS_ROLES)
        rows = read_audit(
            audit_dir,
            limit=limit,
            event=event,
            user_id=user_id,
            log_prompts=_settings().audit_log_prompts,
        )
        return {"success": True, "data": rows, "error": None}

    return app
