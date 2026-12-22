"""Route one prompt to Ollama or the cloud, then log the result."""

from __future__ import annotations

import queue
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx

from switchboard.clients import ollama, openai_compat
from switchboard.config import ALLOWED_PROFILES, SwitchboardConfig, ProfileConfig, load_config
from switchboard.context.assemble import assemble_route_context
from switchboard.gate import RouteGate
from switchboard.log import append_failure, append_run
from switchboard.messages import (
    LOCAL_ATTACHMENT_EXCERPT_CHARS,
    last_user_text,
    normalize_messages,
    truncate_attachment_excerpts,
)
from switchboard.policy import RouteDecision, decide_route
from switchboard.redact import redact_secrets
from switchboard.result import BackendResult, RouteResult, StreamDelta
from switchboard.system_prompt import SYSTEM_PROMPT

START_COMMANDS = {
    "ollama": "Start Ollama, then run .\\scripts\\check-ollama.ps1",
    "unsloth": "Run switchboard local stop, then python -m switchboard.unsloth_serve from .venv-unsloth",
}

DEADLINE_FLOOR_S = 2.0
TTFT_HEARTBEAT_S = 2.0


class RouterError(RuntimeError):
    """Raised when routing cannot produce a model response."""


class DeadlineExceeded(RouterError):
    """Raised when the route wall-clock deadline is hit."""


class LocalTtftTimeout(RouterError):
    """Local backend produced no first token within the TTFT budget."""


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _safe_error(exc: Exception, config: SwitchboardConfig) -> str:
    return redact_secrets(str(exc), config.cloud_api_key)


def _timeout_for(target: str, config: SwitchboardConfig) -> float:
    if target == "cloud":
        return float(config.cloud_timeout_s)
    return float(config.ollama_timeout_s)


LOCAL_TARGETS = frozenset({"ollama", "unsloth"})


def _other_side(target: str, local_backend: str) -> str | None:
    if target in LOCAL_TARGETS:
        return "cloud"
    if target == "cloud":
        return local_backend
    return None


def _can_fallback_to(other: str | None, settings: SwitchboardConfig) -> bool:
    if other is None:
        return False
    if other in LOCAL_TARGETS:
        return True
    return other == "cloud" and settings.cloud_configured


def _model_for(target: str, settings: SwitchboardConfig) -> str:
    if target == "unsloth":
        return settings.unsloth_model
    if target == "ollama":
        return settings.ollama_model
    return settings.cloud_model


def _messages_for_target(
    messages: list[dict[str, str]],
    target: str,
    config: SwitchboardConfig,
) -> list[dict[str, str]]:
    """Local targets get truncated attachment excerpts; cloud keeps full context."""
    if target == "cloud":
        return messages
    return truncate_attachment_excerpts(
        messages,
        max_excerpt_chars=LOCAL_ATTACHMENT_EXCERPT_CHARS,
    )


def _profile_for_packed_target(
    profile: ProfileConfig,
    target: str,
    explain: dict[str, Any],
) -> ProfileConfig:
    """Keep local generation inside the reply tokens the packer reserved."""
    if target not in LOCAL_TARGETS:
        return profile
    try:
        reserved = int(explain.get("reply_reserved") or 0)
    except (TypeError, ValueError):
        return profile
    if reserved < 1:
        return profile
    tokens = min(int(profile.max_completion_tokens), reserved)
    if tokens == profile.max_completion_tokens:
        return profile
    return with_sampling(
        profile,
        temperature=profile.temperature,
        max_completion_tokens=tokens,
    )


def _pack_messages(
    messages: list[dict[str, str]],
    *,
    target: str,
    settings: SwitchboardConfig,
    client: httpx.Client,
    max_completion_tokens: int,
    directory: Any | None = None,
    user_id: str | None = None,
    thread_id: str | None = None,
    attachment_ids: list[str] | None = None,
) -> tuple[list[dict[str, str]], dict[str, Any]]:
    packed = assemble_route_context(
        messages,
        target=target,
        config=settings,
        http_client=client,
        directory=directory,
        user_id=user_id,
        thread_id=thread_id,
        attachment_ids=attachment_ids,
        max_completion_tokens=max_completion_tokens,
    )
    # Keep legacy local truncation for any remaining inlined excerpts.
    return _messages_for_target(packed.messages, target, settings), packed.explain


def _close_stream(stream: Iterator[StreamDelta] | None) -> None:
    if stream is None:
        return
    close = getattr(stream, "close", None)
    if callable(close):
        try:
            close()
        except Exception:
            pass


def _wait_first_delta(
    stream_iter: Iterator[StreamDelta],
    *,
    timeout_s: float,
    soft_timeout_s: float | None = None,
    heartbeat_s: float = TTFT_HEARTBEAT_S,
    should_cancel: Callable[[], bool] | None = None,
) -> Iterator[tuple[str, Any]]:
    """Yield heartbeat/delta/error/ttft while waiting for the first stream chunk.

    soft_timeout_s (when set) ends the wait early so callers can cloud-fallback.
    timeout_s is the hard wait budget (heartbeats continue until then).
    """
    result_q: queue.Queue[tuple[str, Any]] = queue.Queue(maxsize=1)

    def worker() -> None:
        try:
            result_q.put(("delta", next(stream_iter)))
        except Exception as exc:  # noqa: BLE001 — surface to caller as stream failure
            result_q.put(("error", exc))

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    started_at = time.perf_counter()
    hard_budget = max(0.05, float(timeout_s))
    soft_budget = (
        max(0.05, float(soft_timeout_s)) if soft_timeout_s is not None else None
    )
    hard_deadline = started_at + hard_budget
    while True:
        if should_cancel is not None and should_cancel():
            yield ("error", RouterError("client disconnected"))
            return
        now = time.perf_counter()
        elapsed = now - started_at
        if soft_budget is not None and elapsed >= soft_budget:
            yield ("ttft", soft_budget)
            return
        remaining = hard_deadline - now
        if remaining <= 0:
            yield ("timeout", hard_budget)
            return
        wait_for = min(heartbeat_s, remaining)
        if soft_budget is not None:
            wait_for = min(wait_for, max(0.05, soft_budget - elapsed))
        try:
            kind, value = result_q.get(timeout=wait_for)
        except queue.Empty:
            waited_ms = int((time.perf_counter() - started_at) * 1000)
            yield ("heartbeat", max(0, waited_ms))
            continue
        yield (kind, value)
        return


def _remaining_timeout(
    target: str,
    config: SwitchboardConfig,
    *,
    deadline_at: float,
    min_remaining: float,
) -> float:
    remaining = deadline_at - time.perf_counter()
    if remaining < min_remaining:
        raise DeadlineExceeded(f"route deadline exceeded before calling {target}")
    return min(_timeout_for(target, config), remaining)


def with_sampling(
    profile: ProfileConfig,
    *,
    temperature: float | None = None,
    max_completion_tokens: int | None = None,
) -> ProfileConfig:
    """Apply a per-request sampling override without changing the prompt."""
    temp = profile.temperature if temperature is None else float(temperature)
    tokens = (
        profile.max_completion_tokens
        if max_completion_tokens is None
        else int(max_completion_tokens)
    )
    return ProfileConfig(
        name=profile.name,
        system_prompt=profile.system_prompt,
        max_completion_tokens=tokens,
        temperature=temp,
    )


def resolve_profile(config: SwitchboardConfig, profile: str | None) -> ProfileConfig:
    name = (profile or "chat").strip().lower()
    if name not in ALLOWED_PROFILES:
        name = "chat"
    return config.profiles.get(
        name,
        ProfileConfig(
            name="chat",
            system_prompt=SYSTEM_PROMPT,
            max_completion_tokens=config.max_completion_tokens,
            temperature=0.4,
        ),
    )


def _call_target(
    target: str,
    *,
    messages: list[dict[str, str]],
    config: SwitchboardConfig,
    client: httpx.Client,
    timeout: float,
    profile: ProfileConfig,
) -> BackendResult:
    max_tokens = profile.max_completion_tokens
    system_prompt = profile.system_prompt
    temperature = profile.temperature
    if target == "ollama":
        return ollama.chat(
            client,
            base_url=config.ollama_base_url,
            model=config.ollama_model,
            messages=messages,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    if target == "unsloth":
        return openai_compat.chat(
            client,
            base_url=config.unsloth_base_url,
            model=config.unsloth_model,
            messages=messages,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    if target == "cloud":
        if not config.cloud_configured:
            raise RouterError("cloud is unconfigured; set SWITCHBOARD_CLOUD_API_KEY")
        return openai_compat.chat(
            client,
            base_url=config.cloud_base_url,
            model=config.cloud_model,
            messages=messages,
            api_key=config.cloud_api_key,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    raise RouterError(f"unknown route target: {target}")


def _stream_target(
    target: str,
    *,
    messages: list[dict[str, str]],
    config: SwitchboardConfig,
    client: httpx.Client,
    timeout: float,
    profile: ProfileConfig,
) -> Iterator[StreamDelta]:
    max_tokens = profile.max_completion_tokens
    system_prompt = profile.system_prompt
    temperature = profile.temperature
    if target == "ollama":
        return ollama.chat_stream(
            client,
            base_url=config.ollama_base_url,
            model=config.ollama_model,
            messages=messages,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    if target == "unsloth":
        return openai_compat.chat_stream(
            client,
            base_url=config.unsloth_base_url,
            model=config.unsloth_model,
            messages=messages,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    if target == "cloud":
        if not config.cloud_configured:
            raise RouterError("cloud is unconfigured; set SWITCHBOARD_CLOUD_API_KEY")
        return openai_compat.chat_stream(
            client,
            base_url=config.cloud_base_url,
            model=config.cloud_model,
            messages=messages,
            api_key=config.cloud_api_key,
            timeout=timeout,
            max_completion_tokens=max_tokens,
            system_prompt=system_prompt,
            temperature=temperature,
        )
    raise RouterError(f"unknown route target: {target}")


def _down_error(target: str, cause: Exception, config: SwitchboardConfig) -> RouterError:
    command = START_COMMANDS.get(target, "Start the selected server")
    detail = _safe_error(cause, config)
    if target == "cloud":
        return RouterError(f"cloud is unavailable. ({detail})")
    return RouterError(f"{target} is unavailable. {command}. ({detail})")


def _try_call(
    target: str,
    *,
    messages: list[dict[str, str]],
    settings: SwitchboardConfig,
    client: httpx.Client,
    deadline_at: float,
    min_remaining: float,
    profile: ProfileConfig,
) -> BackendResult:
    timeout = _remaining_timeout(
        target,
        settings,
        deadline_at=deadline_at,
        min_remaining=min_remaining,
    )
    return _call_target(
        target,
        messages=messages,
        config=settings,
        client=client,
        timeout=timeout,
        profile=profile,
    )


def _resolve_route(
    prompt_for_policy: str,
    route: str,
    settings: SwitchboardConfig,
    *,
    message_count: int = 1,
    profile: str | None = None,
    has_attachments: bool | None = None,
) -> RouteDecision:
    decision = decide_route(
        prompt_for_policy,
        settings,
        route=route,
        message_count=message_count,
        profile=profile,
        has_attachments=has_attachments,
    )
    skipped: str | None = None
    chosen = decision.chosen
    reasons = decision.reasons
    if chosen == "cloud" and not settings.cloud_configured:
        chosen = settings.local_backend
        skipped = "cloud_unconfigured"
        reasons = decision.reasons + ("cloud_down",)
    elif not settings.cloud_configured:
        skipped = "cloud_unconfigured"
    return RouteDecision(
        chosen=chosen,
        score=decision.score,
        threshold=decision.threshold,
        reasons=reasons,
        escalation_skipped=skipped,
    )


def route_prompt(
    prompt: str | None = None,
    route: str = "auto",
    *,
    messages: list[dict[str, str]] | None = None,
    profile: str | None = None,
    temperature: float | None = None,
    max_completion_tokens: int | None = None,
    config: SwitchboardConfig | None = None,
    http_client: httpx.Client | None = None,
    runs_dir: Path | str | None = None,
    gate: RouteGate | None = None,
    directory: Any | None = None,
    user_id: str | None = None,
    thread_id: str | None = None,
    attachment_ids: list[str] | None = None,
) -> RouteResult:
    settings = config if config is not None else load_config()
    active_profile = with_sampling(
        resolve_profile(settings, profile),
        temperature=temperature,
        max_completion_tokens=max_completion_tokens,
    )
    prepared = normalize_messages(
        messages,
        prompt=prompt,
        system_prompt=active_profile.system_prompt,
        max_history=0,
    )
    prompt_text = last_user_text(prepared) or (prompt or "")
    message_count = sum(1 for item in prepared if item.get("role") != "system")
    has_attachments = bool(attachment_ids)
    if (
        not has_attachments
        and directory is not None
        and user_id
        and thread_id
        and hasattr(directory, "list_attachments")
    ):
        rows = directory.list_attachments(user_id, thread_id)
        has_attachments = bool(rows)
    decision = _resolve_route(
        prompt_text,
        route,
        settings,
        message_count=message_count,
        profile=active_profile.name,
        has_attachments=True if has_attachments else None,
    )
    chosen = decision.chosen
    skipped = decision.escalation_skipped

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    log_dir = Path(runs_dir) if runs_dir is not None else _repo_root() / settings.runs_dir
    started = time.perf_counter()
    deadline_at = started + float(settings.route_deadline_s)
    used = chosen
    failed_side: str | None = None
    fallback = False
    held: str | None = None
    context_explain: dict[str, Any] = {}
    try:
        packed_messages, context_explain = _pack_messages(
            prepared,
            target=chosen,
            settings=settings,
            client=client,
            max_completion_tokens=active_profile.max_completion_tokens,
            directory=directory,
            user_id=user_id,
            thread_id=thread_id,
            attachment_ids=attachment_ids,
        )
        if gate is not None:
            gate.acquire_or_raise(chosen)
            held = chosen
        try:
            backend = _try_call(
                chosen,
                messages=packed_messages,
                settings=settings,
                client=client,
                deadline_at=deadline_at,
                min_remaining=0.05,
                profile=_profile_for_packed_target(
                    active_profile, chosen, context_explain
                ),
            )
        except Exception as first_exc:
            other = _other_side(chosen, settings.local_backend)
            can_fallback = _can_fallback_to(other, settings)
            deadline_hit = isinstance(first_exc, DeadlineExceeded)
            if deadline_hit or not can_fallback or other is None:
                error = (
                    first_exc
                    if isinstance(first_exc, RouterError)
                    else _down_error(chosen, first_exc, settings)
                )
                append_failure(
                    runs_dir=log_dir,
                    prompt=prompt_text,
                    route=chosen,
                    error=str(error),
                    fallback=False,
                    failed_side=chosen,
                    secrets=(settings.cloud_api_key,),
                )
                raise error from first_exc
            if gate is not None and held is not None:
                gate.release(held)
                held = None
            if gate is not None:
                gate.acquire_or_raise(other)
                held = other
            try:
                packed_messages, context_explain = _pack_messages(
                    prepared,
                    target=other,
                    settings=settings,
                    client=client,
                    max_completion_tokens=active_profile.max_completion_tokens,
                    directory=directory,
                    user_id=user_id,
                    thread_id=thread_id,
                    attachment_ids=attachment_ids,
                )
                backend = _try_call(
                    other,
                    messages=packed_messages,
                    settings=settings,
                    client=client,
                    deadline_at=deadline_at,
                    min_remaining=DEADLINE_FLOOR_S,
                    profile=_profile_for_packed_target(
                        active_profile, other, context_explain
                    ),
                )
            except Exception as second_exc:
                error = RouterError(
                    f"{chosen} failed, then {other} failed. "
                    f"({_safe_error(first_exc, settings)}; {_safe_error(second_exc, settings)})"
                )
                append_failure(
                    runs_dir=log_dir,
                    prompt=prompt_text,
                    route=chosen,
                    error=str(error),
                    fallback=True,
                    failed_side=chosen,
                    secrets=(settings.cloud_api_key,),
                )
                raise error from second_exc
            used = other
            failed_side = chosen
            fallback = True
    finally:
        if gate is not None and held is not None:
            gate.release(held)
        if owns_client:
            client.close()

    latency_ms = (time.perf_counter() - started) * 1000
    result = RouteResult(
        response=backend.response,
        route=used,
        local_backend=settings.local_backend,
        model=backend.model,
        prompt_tokens=backend.prompt_tokens,
        completion_tokens=backend.completion_tokens,
        latency_ms=latency_ms,
        escalation_skipped=skipped,
        fallback=fallback,
        failed_side=failed_side,
        score=decision.score,
        threshold=decision.threshold,
        reasons=decision.reasons,
        context=context_explain,
    )
    append_run(
        result,
        runs_dir=log_dir,
        prompt=prompt_text,
        secrets=(settings.cloud_api_key,),
    )
    return result


def stream_route_prompt(
    messages: list[dict[str, str]],
    route: str = "auto",
    *,
    profile: str | None = None,
    temperature: float | None = None,
    max_completion_tokens: int | None = None,
    config: SwitchboardConfig | None = None,
    http_client: httpx.Client | None = None,
    runs_dir: Path | str | None = None,
    gate: RouteGate | None = None,
    should_cancel: Callable[[], bool] | None = None,
    directory: Any | None = None,
    user_id: str | None = None,
    thread_id: str | None = None,
    attachment_ids: list[str] | None = None,
) -> Iterator[dict[str, Any]]:
    """Yield meta/token/done/error events for SSE."""
    settings = config if config is not None else load_config()
    active_profile = with_sampling(
        resolve_profile(settings, profile),
        temperature=temperature,
        max_completion_tokens=max_completion_tokens,
    )
    prepared = normalize_messages(
        messages,
        system_prompt=active_profile.system_prompt,
        max_history=0,
    )
    prompt_text = last_user_text(prepared)
    message_count = sum(1 for item in prepared if item.get("role") != "system")
    has_attachments = bool(attachment_ids)
    if (
        not has_attachments
        and directory is not None
        and user_id
        and thread_id
        and hasattr(directory, "list_attachments")
    ):
        rows = directory.list_attachments(user_id, thread_id)
        has_attachments = bool(rows)
    decision = _resolve_route(
        prompt_text,
        route,
        settings,
        message_count=message_count,
        profile=active_profile.name,
        has_attachments=True if has_attachments else None,
    )
    chosen = decision.chosen
    skipped = decision.escalation_skipped
    explain = decision.explain_dict()

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    log_dir = Path(runs_dir) if runs_dir is not None else _repo_root() / settings.runs_dir
    started = time.perf_counter()
    deadline_at = started + float(settings.route_deadline_s)
    used = chosen
    failed_side: str | None = None
    fallback = False
    full_text_parts: list[str] = []
    model_name = (
        _model_for(chosen, settings)
    )
    prompt_tokens = 0
    completion_tokens = 0
    held: str | None = None
    packed_by_target: dict[str, list[dict[str, str]]] = {}
    context_explain: dict[str, Any] = {}

    def messages_for(target: str) -> list[dict[str, str]]:
        nonlocal context_explain
        if target not in packed_by_target:
            packed_by_target[target], context_explain = _pack_messages(
                prepared,
                target=target,
                settings=settings,
                client=client,
                max_completion_tokens=active_profile.max_completion_tokens,
                directory=directory,
                user_id=user_id,
                thread_id=thread_id,
                attachment_ids=attachment_ids,
            )
            explain["context"] = context_explain
        return packed_by_target[target]

    def open_stream(target: str, *, min_remaining: float) -> Iterator[StreamDelta]:
        timeout = _remaining_timeout(
            target,
            settings,
            deadline_at=deadline_at,
            min_remaining=min_remaining,
        )
        packed = messages_for(target)
        return _stream_target(
            target,
            messages=packed,
            config=settings,
            client=client,
            timeout=timeout,
            profile=_profile_for_packed_target(
                active_profile, target, context_explain
            ),
        )

    def can_fallback_to(other: str | None) -> bool:
        if other is None:
            return False
        return _can_fallback_to(other, settings)

    def fail_open(
        exc: Exception,
        *,
        route_label: str,
        did_fallback: bool,
        side: str,
    ) -> dict[str, Any]:
        error = (
            exc
            if isinstance(exc, RouterError)
            else _down_error(route_label, exc, settings)
        )
        append_failure(
            runs_dir=log_dir,
            prompt=prompt_text,
            route=route_label,
            error=str(error),
            fallback=did_fallback,
            failed_side=side,
            secrets=(settings.cloud_api_key,),
        )
        return {
            "type": "error",
            "message": redact_secrets(str(error), settings.cloud_api_key),
        }

    try:
        # Pack once up front so explain includes context budgets before TTFT wait.
        messages_for(chosen)
        # Emit immediately so the UI can show routing/thinking before the
        # first model token (prompt eval / cold start can take seconds).
        yield {
            "type": "status",
            "phase": "routing",
            "route": chosen,
            "model": model_name,
            "profile": active_profile.name,
            "explain": explain,
        }
        yield {
            "type": "status",
            "phase": "thinking",
            "route": chosen,
            "model": model_name,
            "profile": active_profile.name,
            "explain": explain,
        }
        if gate is not None:
            gate.acquire_or_raise(chosen)
            held = chosen
        stream: Iterator[StreamDelta] | None = None
        stream_iter: Iterator[StreamDelta]
        first_delta: StreamDelta
        first_exc: Exception | None = None
        try:
            stream = open_stream(chosen, min_remaining=0.05)
            stream_iter = iter(stream)
            if chosen == "cloud":
                first_delta = next(stream_iter)
            else:
                remaining_hard = max(
                    0.05,
                    min(
                        float(settings.ollama_timeout_s),
                        deadline_at - time.perf_counter(),
                    ),
                )
                soft = (
                    float(settings.local_ttft_s)
                    if settings.cloud_configured and float(settings.local_ttft_s) > 0
                    else None
                )
                got_first = False
                for kind, value in _wait_first_delta(
                    stream_iter,
                    timeout_s=remaining_hard,
                    soft_timeout_s=soft,
                    should_cancel=should_cancel,
                ):
                    if kind == "heartbeat":
                        yield {
                            "type": "status",
                            "phase": "thinking",
                            "route": chosen,
                            "model": model_name,
                            "profile": active_profile.name,
                            "wait_ms": int(value),
                            "explain": explain,
                        }
                        continue
                    if kind == "delta":
                        first_delta = value
                        got_first = True
                        break
                    if kind == "ttft":
                        first_exc = LocalTtftTimeout(
                            f"local first token exceeded {settings.local_ttft_s}s"
                        )
                        break
                    if kind == "timeout":
                        first_exc = LocalTtftTimeout(
                            f"local first token exceeded {int(remaining_hard)}s"
                        )
                        break
                    # error from worker / cancel
                    raise value  # type: ignore[misc]
                if not got_first and first_exc is None:
                    first_exc = LocalTtftTimeout(
                        f"local first token exceeded {settings.local_ttft_s}s"
                    )
                if first_exc is not None:
                    raise first_exc
        except Exception as opened_exc:
            first_exc = opened_exc
            _close_stream(stream)
            stream = None
            other = _other_side(chosen, settings.local_backend)
            deadline_hit = isinstance(first_exc, DeadlineExceeded)
            if deadline_hit or not can_fallback_to(other) or other is None:
                yield fail_open(
                    first_exc,
                    route_label=chosen,
                    did_fallback=False,
                    side=chosen,
                )
                return
            if gate is not None and held is not None:
                gate.release(held)
                held = None
            if gate is not None:
                gate.acquire_or_raise(other)
                held = other
            try:
                stream = open_stream(other, min_remaining=DEADLINE_FLOOR_S)
                stream_iter = iter(stream)
                first_delta = next(stream_iter)
            except Exception as second_exc:
                _close_stream(stream)
                stream = None
                error = RouterError(
                    f"{chosen} failed, then {other} failed. "
                    f"({_safe_error(first_exc, settings)}; {_safe_error(second_exc, settings)})"
                )
                yield fail_open(
                    error,
                    route_label=chosen,
                    did_fallback=True,
                    side=chosen,
                )
                return
            used = other
            failed_side = chosen
            fallback = True
            model_name = (
                _model_for(used, settings)
            )
            if isinstance(first_exc, LocalTtftTimeout):
                explain = {
                    **explain,
                    "fallback_reason": "ttft_timeout",
                    "chosen": used,
                }

        yield {
            "type": "meta",
            "route": used,
            "model": first_delta.model or model_name,
            "profile": active_profile.name,
            "fallback": fallback,
            "failed_side": failed_side,
            "escalation_skipped": skipped,
            "explain": {
                **explain,
                "chosen": used,
            },
        }

        thinking_parts: list[str] = []
        emitted_generating = False

        def handle_delta(delta: StreamDelta) -> list[dict[str, Any]]:
            nonlocal model_name, prompt_tokens, completion_tokens, emitted_generating
            events: list[dict[str, Any]] = []
            if delta.model:
                model_name = delta.model
            if delta.thinking:
                thinking_parts.append(delta.thinking)
                events.append({"type": "thinking", "text": delta.thinking})
            if delta.text:
                if not emitted_generating:
                    events.append(
                        {
                            "type": "status",
                            "phase": "generating",
                            "route": used,
                            "model": model_name,
                            "explain": explain,
                        }
                    )
                    emitted_generating = True
                full_text_parts.append(delta.text)
                token_event: dict[str, Any] = {"type": "token", "text": delta.text}
                if delta.prompt_tokens:
                    token_event["prompt_tokens"] = delta.prompt_tokens
                if delta.completion_tokens:
                    token_event["completion_tokens"] = delta.completion_tokens
                events.append(token_event)
            if delta.done:
                prompt_tokens = delta.prompt_tokens
                completion_tokens = delta.completion_tokens
            return events

        def _abort_if_needed() -> None:
            if should_cancel is not None and should_cancel():
                raise RouterError("client disconnected")
            if time.perf_counter() >= deadline_at:
                raise DeadlineExceeded("route deadline exceeded during stream")

        _abort_if_needed()
        for event in handle_delta(first_delta):
            yield event

        for delta in stream_iter:
            _abort_if_needed()
            for event in handle_delta(delta):
                yield event

        latency_ms = (time.perf_counter() - started) * 1000
        response_text = "".join(full_text_parts)
        thinking_text = "".join(thinking_parts)
        if not response_text.strip():
            error = RouterError("model returned an empty response")
            append_failure(
                runs_dir=log_dir,
                prompt=prompt_text,
                route=used,
                error=str(error),
                fallback=fallback,
                failed_side=failed_side,
                secrets=(settings.cloud_api_key,),
            )
            yield {
                "type": "error",
                "message": str(error),
            }
            return

        result = RouteResult(
            response=response_text,
            route=used,
            local_backend=settings.local_backend,
            model=model_name,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            latency_ms=latency_ms,
            escalation_skipped=skipped,
            fallback=fallback,
            failed_side=failed_side,
            score=decision.score,
            threshold=decision.threshold,
            reasons=decision.reasons,
            context=context_explain or None,
        )
        append_run(
            result,
            runs_dir=log_dir,
            prompt=prompt_text,
            secrets=(settings.cloud_api_key,),
        )
        done_explain = result.explain_dict()
        if explain.get("fallback_reason"):
            done_explain["fallback_reason"] = explain["fallback_reason"]
        # Prefer live stream explain (includes context) when result lacks it.
        if explain.get("context") and not done_explain.get("context"):
            done_explain["context"] = explain["context"]
        yield {
            "type": "done",
            "response": response_text,
            "thinking": thinking_text,
            "route": used,
            "model": model_name,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
            "latency_ms": latency_ms,
            "fallback": fallback,
            "failed_side": failed_side,
            "escalation_skipped": skipped,
            "explain": done_explain,
        }
    except Exception as exc:
        # Mid-stream failure after tokens started: no fallback.
        error = (
            exc
            if isinstance(exc, RouterError)
            else _down_error(used, exc, settings)
        )
        append_failure(
            runs_dir=log_dir,
            prompt=prompt_text,
            route=used,
            error=str(error),
            fallback=fallback,
            failed_side=failed_side or used,
            secrets=(settings.cloud_api_key,),
        )
        yield {
            "type": "error",
            "message": redact_secrets(str(error), settings.cloud_api_key),
        }
    finally:
        if gate is not None and held is not None:
            gate.release(held)
        if owns_client:
            client.close()
