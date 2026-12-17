"""HTTP API for routing, health, threads, and metrics. UI lives in Next.js."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
from fastapi import Cookie, FastAPI, File, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, model_validator

from switchboard.audit import append_audit
from switchboard.auth import token_fingerprint, verify_bearer
from switchboard.config import ALLOWED_PROFILES, SwitchboardConfig, load_config
from switchboard.directory import TeamDirectory, UserSettings
from switchboard.gate import GateFullError, RouteGate
from switchboard.maria_store import MariaDirectory
from switchboard.passwords import CredentialError
from switchboard.metrics import summarize_audit
from switchboard.rate_limit import RateLimiter
from switchboard.messages import last_user_text
from switchboard.router import RouterError, route_prompt, stream_route_prompt
from switchboard.status import status_payload
from switchboard.store import ThreadStore
from switchboard.uploads import UploadError, excerpt_from_upload
from switchboard.clients import ollama as ollama_client

UI_ORIGIN_LOCALHOST = "http://localhost:3000"
UI_ORIGIN_LOOPBACK = "http://127.0.0.1:3000"
# Same-origin Next proxy is preferred; keep localhost CORS for direct API calls.
# Private-network Origin (http://192.168.x.x:3000) is allowed via regex below.
CORS_ORIGINS = (UI_ORIGIN_LOOPBACK, UI_ORIGIN_LOCALHOST)
CORS_ORIGIN_REGEX = r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?$"
PUBLIC_PATHS = frozenset({"/", "/health", "/ready", "/auth/login", "/auth/register"})
SESSION_COOKIE = "switchboard_session"
ALLOWED_ROUTES = frozenset({"auto", "ollama", "cloud"})
_METRICS_CACHE_TTL_S = 5.0


class ChatMessage(BaseModel):
    role: str
    content: str = ""


class RouteRequest(BaseModel):
    prompt: str | None = None
    messages: list[ChatMessage] | None = None
    route: str = "auto"
    profile: str = "chat"
    temperature: float | None = None
    max_completion_tokens: int | None = None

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
    max_completion_tokens: int = 128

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
    settings = config if config is not None else load_config()
    root = _repo_root()

    def _resolve_path(raw: str) -> Path:
        path = Path(raw)
        return path if path.is_absolute() else root / path

    audit_dir = _resolve_path(settings.audit_dir)
    thread_store = store or ThreadStore(_resolve_path(settings.sqlite_path))
    limiter = RateLimiter(requests_per_minute=settings.rate_limit_per_minute)
    gate = RouteGate(
        local_inflight=settings.local_inflight,
        cloud_inflight=settings.cloud_inflight,
    )
    secrets = tuple(
        secret for secret in (settings.cloud_api_key, *settings.api_tokens) if secret
    )
    metrics_cache: dict[str, Any] = {"at": 0.0, "data": None}

    shared_client = http_client
    owns_shared_client = False
    if shared_client is None:
        shared_client = httpx.Client(
            limits=httpx.Limits(
                max_connections=settings.local_inflight + settings.cloud_inflight + 8,
                max_keepalive_connections=settings.local_inflight
                + settings.cloud_inflight
                + 4,
            ),
            timeout=httpx.Timeout(settings.ollama_timeout_s, connect=10.0),
        )
        owns_shared_client = True

    app = FastAPI(title="switchboard")
    app.state.settings = settings
    app.state.store = thread_store
    app.state.gate = gate
    app.state.http_client = shared_client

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
        session_token = request.cookies.get(SESSION_COOKIE, "")
        if directory is not None and session_token:
            account = await asyncio.to_thread(directory.user_for_token, session_token)
            if account is not None:
                user_id = account.id
                token = f"user:{account.username}"
        if not user_id and settings.auth_enabled:
            matched = verify_bearer(
                request.headers.get("Authorization"), settings.api_tokens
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
        elif not settings.auth_enabled and not user_id:
            token = ""
        request.state.user_id = user_id
        request.state.api_token = token
        request.state.token_fp = token_fingerprint(token) if token else ""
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
        detail: dict[str, Any] = {"ollama": False, "database": directory is None}
        try:
            await asyncio.to_thread(
                ollama_client.list_models,
                shared_client,
                base_url=settings.ollama_base_url,
                timeout=float(settings.status_timeout_s),
            )
            detail["ollama"] = True
        except Exception as exc:
            detail["ollama_error"] = str(exc)
        if directory is not None:
            try:
                await asyncio.to_thread(directory.user_for_token, "")
                detail["database"] = True
            except Exception as exc:
                detail["database"] = False
                detail["database_error"] = str(exc)
        else:
            detail["database"] = True
        ok = bool(detail.get("ollama")) and bool(detail.get("database"))
        return JSONResponse(
            {"status": "ready" if ok else "not_ready", "detail": detail},
            status_code=200 if ok else 503,
        )

    @app.get("/status")
    def status() -> dict[str, Any]:
        payload = status_payload(settings, shared_client)
        return {"success": True, "data": payload, "error": None}

    @app.get("/metrics")
    def metrics() -> dict[str, Any]:
        now = time.monotonic()
        cached = metrics_cache.get("data")
        if cached is not None and (now - float(metrics_cache["at"])) < _METRICS_CACHE_TTL_S:
            data = cached
        else:
            data = summarize_audit(audit_dir)
            metrics_cache["data"] = data
            metrics_cache["at"] = now
        return {
            "success": True,
            "data": data,
            "error": None,
        }

    def _require_directory() -> TeamDirectory:
        if directory is None:
            raise HTTPException(status_code=503, detail="account directory is not configured")
        return directory

    def _session_body(accounts: TeamDirectory, user_id: str, username: str) -> dict[str, Any]:
        return {
            "success": True,
            "data": {
                "user": {"id": user_id, "username": username},
                "settings": accounts.settings_for(user_id).as_dict(),
            },
            "error": None,
        }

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
    def register(body: AuthBody) -> Response:
        accounts = _require_directory()
        try:
            user, token = accounts.register(body.username, body.password)
        except CredentialError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return _with_cookie(_session_body(accounts, user.id, user.username), token)

    @app.post("/auth/login")
    def login(body: AuthBody) -> Response:
        accounts = _require_directory()
        try:
            user, token = accounts.login(body.username, body.password)
        except CredentialError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        return _with_cookie(_session_body(accounts, user.id, user.username), token)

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
        return _session_body(accounts, user.id, user.username)

    @app.put("/auth/settings")
    def put_settings(body: SettingsBody, request: Request) -> dict[str, Any]:
        accounts = _require_directory()
        user_id = getattr(request.state, "user_id", "")
        if not user_id:
            raise HTTPException(status_code=401, detail="unauthorized")
        saved = accounts.save_settings(
            user_id,
            UserSettings(
                route=body.route,
                profile=body.profile,
                temperature=body.temperature,
                max_completion_tokens=body.max_completion_tokens,
            ),
        )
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
        data = await file.read(512 * 1024 + 1)
        try:
            excerpt = excerpt_from_upload(file.filename or "", data)
        except UploadError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        row = directory.add_attachment(
            owner,
            thread_id,
            filename=file.filename or "upload.txt",
            excerpt=excerpt,
        )
        if row is None:
            raise HTTPException(status_code=404, detail="thread not found")
        return {"success": True, "data": row.as_dict(), "error": None}

    def _audit_prompt(body: RouteRequest) -> str | None:
        if body.prompt and body.prompt.strip():
            return body.prompt
        if body.messages:
            return last_user_text([item.model_dump() for item in body.messages]) or None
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
        audit_prompt = _audit_prompt(body)
        try:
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
                config=settings,
                http_client=shared_client,
                gate=gate,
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
                log_prompts=settings.audit_log_prompts,
                secrets=secrets,
                latency_ms=(time.perf_counter() - started) * 1000,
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
            log_prompts=settings.audit_log_prompts,
            secrets=secrets,
            latency_ms=result.latency_ms,
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
        )
        payload = result.as_dict()
        payload["profile"] = body.profile
        return {"success": True, "data": payload, "error": None}

    @app.post("/route/stream")
    def route_stream(body: RouteRequest, request: Request) -> StreamingResponse:
        _require_route_budget(request)
        token_fp = getattr(request.state, "token_fp", "")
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
            try:
                stream = stream_route_prompt(
                    raw_messages,
                    route=body.route,
                    profile=body.profile,
                    temperature=body.temperature,
                    max_completion_tokens=body.max_completion_tokens,
                    config=settings,
                    http_client=shared_client,
                    gate=gate,
                )
                for event in stream:
                    if await request.is_disconnected():
                        error_message = "client disconnected"
                        break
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
                    yield _sse(event)
                    # Let the event loop flush each SSE chunk to the client.
                    await asyncio.sleep(0)
            except GateFullError as exc:
                error_message = str(exc)
                yield _sse({"type": "error", "message": error_message})
            except Exception as exc:
                error_message = str(exc)
                yield _sse({"type": "error", "message": error_message})
            finally:
                if stream is not None:
                    close = getattr(stream, "close", None)
                    if callable(close):
                        close()
                append_audit(
                    audit_dir=audit_dir,
                    event="route_stream",
                    token_fp=token_fp,
                    route=final_route,
                    model=final_model,
                    success=success,
                    error=error_message,
                    prompt=audit_prompt,
                    log_prompts=settings.audit_log_prompts,
                    secrets=secrets,
                    latency_ms=(time.perf_counter() - started) * 1000,
                    prompt_tokens=prompt_tokens or None,
                    completion_tokens=completion_tokens or None,
                )

        return StreamingResponse(
            event_source(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    return app
