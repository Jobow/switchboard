"""OpenAI-compatible chat client used for Unsloth and the cloud."""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any

import httpx

from switchboard.messages import normalize_messages
from switchboard.result import BackendResult, ClientError, StreamDelta
from switchboard.system_prompt import SYSTEM_PROMPT


def models_url(base_url: str) -> str:
    """Health-check URL for an OpenAI-compatible server. Does not generate."""
    base = base_url.rstrip("/")
    if base.endswith("/v1") or base.endswith("/openai"):
        return f"{base}/models"
    return f"{base}/v1/models"


def chat_completions_url(base_url: str) -> str:
    """Build the chat URL for OpenAI, Gemini OpenAI-compat, or a local /v1 server."""
    base = base_url.rstrip("/")
    if base.endswith("/v1") or base.endswith("/openai"):
        return f"{base}/chat/completions"
    return f"{base}/v1/chat/completions"


def _is_connect_failure(exc: BaseException) -> bool:
    return isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout))


def _build_messages(
    *,
    prompt: str | None,
    messages: list[dict[str, str]] | None,
    system_prompt: str,
) -> list[dict[str, str]]:
    return normalize_messages(
        messages,
        prompt=prompt,
        system_prompt=system_prompt,
    )


def chat(
    client: httpx.Client,
    *,
    base_url: str,
    model: str,
    prompt: str | None = None,
    messages: list[dict[str, str]] | None = None,
    api_key: str = "",
    timeout: float = 120.0,
    max_completion_tokens: int = 256,
    system_prompt: str = SYSTEM_PROMPT,
    temperature: float | None = None,
) -> BackendResult:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload: dict[str, Any] = {
        "model": model,
        "messages": _build_messages(
            prompt=prompt, messages=messages, system_prompt=system_prompt
        ),
        "max_tokens": max_completion_tokens,
    }
    if temperature is not None:
        payload["temperature"] = temperature
    url = chat_completions_url(base_url)
    last_exc: Exception | None = None
    data: Any = None
    for attempt in range(2):
        try:
            response = client.post(url, json=payload, headers=headers, timeout=timeout)
            response.raise_for_status()
            data = response.json()
            break
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0 and _is_connect_failure(exc):
                continue
            raise ClientError(f"openai-compatible chat failed: {exc}") from exc
        except ValueError as exc:
            raise ClientError("openai-compatible chat returned invalid JSON") from exc
    else:
        raise ClientError(f"openai-compatible chat failed: {last_exc}") from last_exc

    choices = data.get("choices") if isinstance(data, dict) else None
    first = choices[0] if isinstance(choices, list) and choices else None
    message = first.get("message") if isinstance(first, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise ClientError("openai-compatible chat returned an empty response")

    usage = data.get("usage") if isinstance(data, dict) else None
    usage = usage if isinstance(usage, dict) else {}
    try:
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        completion_tokens = int(usage.get("completion_tokens") or 0)
    except (TypeError, ValueError) as exc:
        raise ClientError("openai-compatible chat returned invalid usage") from exc
    return BackendResult(
        response=content,
        model=str(data.get("model") or model),
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
    )


def _iter_openai_stream(
    response: httpx.Response, *, model: str
) -> Iterator[StreamDelta]:
    saw_text = False
    prompt_tokens = 0
    completion_tokens = 0
    used_model = model
    for line in response.iter_lines():
        if not line:
            continue
        text = line.strip()
        if not text.startswith("data:"):
            continue
        payload = text[5:].strip()
        if payload == "[DONE]":
            break
        try:
            data = json.loads(payload)
        except json.JSONDecodeError as exc:
            raise ClientError("openai-compatible chat returned invalid JSON") from exc
        if not isinstance(data, dict):
            continue
        if data.get("model"):
            used_model = str(data["model"])
        usage = data.get("usage")
        if isinstance(usage, dict):
            try:
                if usage.get("prompt_tokens") is not None:
                    prompt_tokens = int(usage["prompt_tokens"])
                if usage.get("completion_tokens") is not None:
                    completion_tokens = int(usage["completion_tokens"])
            except (TypeError, ValueError) as exc:
                raise ClientError(
                    "openai-compatible chat returned invalid usage"
                ) from exc
        choices = data.get("choices")
        # Usage-only final chunks may have an empty choices list.
        if not isinstance(choices, list) or not choices:
            continue
        first = choices[0]
        if not isinstance(first, dict):
            continue
        delta = first.get("delta")
        if isinstance(delta, dict):
            thinking_piece = delta.get("reasoning_content") or delta.get("thinking")
            if isinstance(thinking_piece, str) and thinking_piece:
                yield StreamDelta(thinking=thinking_piece, model=used_model)
            piece = delta.get("content")
            if isinstance(piece, str) and piece:
                saw_text = True
                yield StreamDelta(text=piece, model=used_model)
    if not saw_text:
        raise ClientError("openai-compatible chat returned an empty response")
    yield StreamDelta(
        model=used_model,
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        done=True,
    )


def chat_stream(
    client: httpx.Client,
    *,
    base_url: str,
    model: str,
    prompt: str | None = None,
    messages: list[dict[str, str]] | None = None,
    api_key: str = "",
    timeout: float = 120.0,
    max_completion_tokens: int = 256,
    system_prompt: str = SYSTEM_PROMPT,
    temperature: float | None = None,
) -> Iterator[StreamDelta]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload: dict[str, Any] = {
        "model": model,
        "messages": _build_messages(
            prompt=prompt, messages=messages, system_prompt=system_prompt
        ),
        "max_tokens": max_completion_tokens,
        "stream": True,
        # OpenAI + Gemini OpenAI-compat omit usage on stream chunks unless asked.
        "stream_options": {"include_usage": True},
    }
    if temperature is not None:
        payload["temperature"] = temperature
    url = chat_completions_url(base_url)
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            with client.stream(
                "POST", url, json=payload, headers=headers, timeout=timeout
            ) as response:
                response.raise_for_status()
                yield from _iter_openai_stream(response, model=model)
                return
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0 and _is_connect_failure(exc):
                continue
            raise ClientError(f"openai-compatible chat failed: {exc}") from exc
    raise ClientError(f"openai-compatible chat failed: {last_exc}") from last_exc
