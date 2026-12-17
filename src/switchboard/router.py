"""Route one prompt to Ollama or the cloud, then log the result."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx

from switchboard.clients import ollama, openai_compat
from switchboard.config import ALLOWED_PROFILES, SwitchboardConfig, ProfileConfig, load_config
from switchboard.gate import RouteGate
from switchboard.log import append_failure, append_run
from switchboard.messages import last_user_text, normalize_messages
from switchboard.policy import choose_route
from switchboard.redact import redact_secrets
from switchboard.result import BackendResult, RouteResult, StreamDelta
from switchboard.system_prompt import SYSTEM_PROMPT

START_COMMANDS = {
    "ollama": "Start Ollama, then run .\\scripts\\check-ollama.ps1",
    "unsloth": "Run switchboard local stop, then python -m switchboard.unsloth_serve from .venv-unsloth",
}

DEADLINE_FLOOR_S = 2.0


class RouterError(RuntimeError):
    """Raised when routing cannot produce a model response."""


class DeadlineExceeded(RouterError):
    """Raised when the route wall-clock deadline is hit."""


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _safe_error(exc: Exception, config: SwitchboardConfig) -> str:
    return redact_secrets(str(exc), config.cloud_api_key)


def _timeout_for(target: str, config: SwitchboardConfig) -> float:
    if target == "cloud":
        return float(config.cloud_timeout_s)
    return float(config.ollama_timeout_s)


def _other_side(target: str, local_backend: str) -> str | None:
    if target == local_backend:
        return "cloud"
    if target == "cloud":
        return local_backend
    return None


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
) -> tuple[str, str | None]:
    chosen = choose_route(
        prompt_for_policy,
        settings,
        route=route,
        message_count=message_count,
    )
    skipped: str | None = None
    if chosen == "cloud" and not settings.cloud_configured:
        chosen = settings.local_backend
        skipped = "cloud_unconfigured"
    elif not settings.cloud_configured:
        skipped = "cloud_unconfigured"
    return chosen, skipped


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
    )
    prompt_text = last_user_text(prepared) or (prompt or "")
    message_count = sum(1 for item in prepared if item.get("role") != "system")
    chosen, skipped = _resolve_route(
        prompt_text, route, settings, message_count=message_count
    )

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    log_dir = Path(runs_dir) if runs_dir is not None else _repo_root() / settings.runs_dir
    started = time.perf_counter()
    deadline_at = started + float(settings.route_deadline_s)
    used = chosen
    failed_side: str | None = None
    fallback = False
    held: str | None = None
    try:
        if gate is not None:
            gate.acquire_or_raise(chosen)
            held = chosen
        try:
            backend = _try_call(
                chosen,
                messages=prepared,
                settings=settings,
                client=client,
                deadline_at=deadline_at,
                min_remaining=0.05,
                profile=active_profile,
            )
        except Exception as first_exc:
            other = _other_side(chosen, settings.local_backend)
            can_fallback = other == settings.local_backend or (
                other == "cloud" and settings.cloud_configured
            )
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
                backend = _try_call(
                    other,
                    messages=prepared,
                    settings=settings,
                    client=client,
                    deadline_at=deadline_at,
                    min_remaining=DEADLINE_FLOOR_S,
                    profile=active_profile,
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
    )
    prompt_text = last_user_text(prepared)
    message_count = sum(1 for item in prepared if item.get("role") != "system")
    chosen, skipped = _resolve_route(
        prompt_text, route, settings, message_count=message_count
    )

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
        settings.ollama_model if chosen == "ollama" else settings.cloud_model
    )
    prompt_tokens = 0
    completion_tokens = 0
    held: str | None = None

    def open_stream(target: str, *, min_remaining: float) -> Iterator[StreamDelta]:
        timeout = _remaining_timeout(
            target,
            settings,
            deadline_at=deadline_at,
            min_remaining=min_remaining,
        )
        return _stream_target(
            target,
            messages=prepared,
            config=settings,
            client=client,
            timeout=timeout,
            profile=active_profile,
        )

    try:
        # Emit immediately so the UI can show a thinking phase before the
        # first model token (prompt eval / cold start can take seconds).
        yield {
            "type": "status",
            "phase": "thinking",
            "route": chosen,
            "model": model_name,
            "profile": active_profile.name,
        }
        if gate is not None:
            gate.acquire_or_raise(chosen)
            held = chosen
        stream: Iterator[StreamDelta] | None = None
        try:
            stream = open_stream(chosen, min_remaining=0.05)
            # Peek first event without consuming tokens incorrectly —
            # iterate manually so we can fallback before first token.
            stream_iter = iter(stream)
            first_delta = next(stream_iter)
        except Exception as first_exc:
            other = _other_side(chosen, settings.local_backend)
            can_fallback = other == settings.local_backend or (
                other == "cloud" and settings.cloud_configured
            )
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
                yield {
                    "type": "error",
                    "message": redact_secrets(str(error), settings.cloud_api_key),
                }
                return
            if gate is not None and held is not None:
                gate.release(held)
                held = None
            if gate is not None:
                gate.acquire_or_raise(other)
                held = other
            try:
                stream_iter = iter(open_stream(other, min_remaining=DEADLINE_FLOOR_S))
                first_delta = next(stream_iter)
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
                yield {
                    "type": "error",
                    "message": redact_secrets(str(error), settings.cloud_api_key),
                }
                return
            used = other
            failed_side = chosen
            fallback = True
            model_name = (
                settings.ollama_model if used == "ollama" else settings.cloud_model
            )

        yield {
            "type": "meta",
            "route": used,
            "model": first_delta.model or model_name,
            "profile": active_profile.name,
            "fallback": fallback,
            "failed_side": failed_side,
            "escalation_skipped": skipped,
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
                        }
                    )
                    emitted_generating = True
                full_text_parts.append(delta.text)
                events.append({"type": "token", "text": delta.text})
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
        )
        append_run(
            result,
            runs_dir=log_dir,
            prompt=prompt_text,
            secrets=(settings.cloud_api_key,),
        )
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
