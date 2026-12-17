"""Ollama HTTP client. Chat supports non-streaming and streaming."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx

from switchboard.messages import normalize_messages
from switchboard.result import BackendResult, ClientError, StreamDelta
from switchboard.system_prompt import SYSTEM_PROMPT

# Keep the local model resident (-1 = never idle-unload) and bound context snappy.
# Must be int -1 (string "-1" is rejected by Ollama as a bad duration).
OLLAMA_KEEP_ALIVE: int | str = -1
OLLAMA_NUM_CTX_MIN = 512
OLLAMA_NUM_CTX_MAX = 2048
# Back-compat alias used by tests / callers that expect a single default.
OLLAMA_NUM_CTX = 1024
OLLAMA_CONNECT_TIMEOUT_S = 10.0


def _url(base_url: str, path: str) -> str:
    return f"{base_url.rstrip('/')}{path}"


def _is_connect_failure(exc: BaseException) -> bool:
    return isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout))


def _request_timeout(timeout: float) -> httpx.Timeout:
    return httpx.Timeout(timeout, connect=OLLAMA_CONNECT_TIMEOUT_S)


def _estimate_num_ctx(
    messages: list[dict[str, str]], *, max_completion_tokens: int
) -> int:
    """Pick the smallest power-of-two context that fits prompt + reply headroom."""
    chars = sum(len(str(item.get("content") or "")) for item in messages)
    # ~4 chars/token plus reply budget and a small template cushion.
    need = (chars // 4) + int(max_completion_tokens) + 64
    for size in (512, 1024, 2048):
        if need <= size:
            return max(OLLAMA_NUM_CTX_MIN, size)
    return OLLAMA_NUM_CTX_MAX


def _chat_options(
    *,
    messages: list[dict[str, str]],
    max_completion_tokens: int,
    temperature: float | None,
) -> dict[str, Any]:
    options: dict[str, Any] = {
        "num_predict": max_completion_tokens,
        "num_ctx": _estimate_num_ctx(
            messages, max_completion_tokens=max_completion_tokens
        ),
    }
    if temperature is not None:
        options["temperature"] = temperature
    return options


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
    timeout: float = 120.0,
    max_completion_tokens: int = 256,
    system_prompt: str = SYSTEM_PROMPT,
    temperature: float | None = None,
) -> BackendResult:
    built = _build_messages(
        prompt=prompt, messages=messages, system_prompt=system_prompt
    )
    payload = {
        "model": model,
        "messages": built,
        "stream": False,
        "keep_alive": OLLAMA_KEEP_ALIVE,
        "options": _chat_options(
            messages=built,
            max_completion_tokens=max_completion_tokens,
            temperature=temperature,
        ),
    }
    url = _url(base_url, "/api/chat")
    last_exc: Exception | None = None
    data: Any = None
    for attempt in range(2):
        try:
            response = client.post(
                url, json=payload, timeout=_request_timeout(timeout)
            )
            response.raise_for_status()
            data = response.json()
            break
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0 and _is_connect_failure(exc):
                continue
            raise ClientError(f"ollama chat failed: {exc}") from exc
        except ValueError as exc:
            raise ClientError("ollama chat returned invalid JSON") from exc
    else:
        raise ClientError(f"ollama chat failed: {last_exc}") from last_exc

    message = data.get("message") if isinstance(data, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise ClientError("ollama chat returned an empty response")

    try:
        prompt_tokens = int(data.get("prompt_eval_count") or 0)
        completion_tokens = int(data.get("eval_count") or 0)
    except (TypeError, ValueError) as exc:
        raise ClientError("ollama chat returned invalid token counts") from exc
    return BackendResult(
        response=content,
        model=str(data.get("model") or model),
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
    )


def _iter_ollama_stream(
    response: httpx.Response, *, model: str
) -> Iterator[StreamDelta]:
    saw_text = False
    prompt_tokens = 0
    completion_tokens = 0
    used_model = model
    for line in response.iter_lines():
        if not line or not line.strip():
            continue
        try:
            data = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ClientError("ollama chat returned invalid JSON") from exc
        if not isinstance(data, dict):
            continue
        if data.get("model"):
            used_model = str(data["model"])
        message = data.get("message")
        if isinstance(message, dict):
            thinking_piece = message.get("thinking")
            if isinstance(thinking_piece, str) and thinking_piece:
                yield StreamDelta(thinking=thinking_piece, model=used_model)
            piece = message.get("content")
            if isinstance(piece, str) and piece:
                saw_text = True
                yield StreamDelta(text=piece, model=used_model)
        if data.get("done") is True:
            try:
                prompt_tokens = int(data.get("prompt_eval_count") or 0)
                completion_tokens = int(data.get("eval_count") or 0)
            except (TypeError, ValueError) as exc:
                raise ClientError(
                    "ollama chat returned invalid token counts"
                ) from exc
            break
    if not saw_text:
        raise ClientError("ollama chat returned an empty response")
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
    timeout: float = 120.0,
    max_completion_tokens: int = 256,
    system_prompt: str = SYSTEM_PROMPT,
    temperature: float | None = None,
) -> Iterator[StreamDelta]:
    built = _build_messages(
        prompt=prompt, messages=messages, system_prompt=system_prompt
    )
    payload = {
        "model": model,
        "messages": built,
        "stream": True,
        "keep_alive": OLLAMA_KEEP_ALIVE,
        "options": _chat_options(
            messages=built,
            max_completion_tokens=max_completion_tokens,
            temperature=temperature,
        ),
    }
    url = _url(base_url, "/api/chat")
    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            with client.stream(
                "POST", url, json=payload, timeout=_request_timeout(timeout)
            ) as response:
                response.raise_for_status()
                yield from _iter_ollama_stream(response, model=model)
                return
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0 and _is_connect_failure(exc):
                continue
            raise ClientError(f"ollama chat failed: {exc}") from exc
    raise ClientError(f"ollama chat failed: {last_exc}") from last_exc


def list_models(client: httpx.Client, *, base_url: str, timeout: float = 10.0) -> list[str]:
    try:
        response = client.get(_url(base_url, "/api/tags"), timeout=timeout)
        response.raise_for_status()
        data = response.json()
    except httpx.HTTPError as exc:
        raise ClientError(f"ollama tags failed: {exc}") from exc
    except ValueError as exc:
        raise ClientError("ollama tags returned invalid JSON") from exc
    models = data.get("models") if isinstance(data, dict) else None
    if not isinstance(models, list):
        return []
    names: list[str] = []
    for item in models:
        if isinstance(item, dict) and isinstance(item.get("name"), str):
            names.append(item["name"])
    return names


def _modelfile_from(modelfile: str) -> str:
    parsed = _parse_modelfile(modelfile)
    source = parsed.get("from")
    if not isinstance(source, str) or not source:
        raise ClientError("ollama create requires a FROM line")
    return source


def _parse_modelfile(modelfile: str) -> dict[str, Any]:
    """Map Modelfile text to Ollama /api/create fields (from/system/parameters)."""
    source: str | None = None
    parameters: dict[str, Any] = {}
    system_parts: list[str] = []
    in_system = False
    system_quote: str | None = None

    for raw in modelfile.splitlines():
        line = raw.rstrip("\n")
        stripped = line.strip()
        if in_system:
            if system_quote and stripped.endswith(system_quote):
                body = stripped[: -len(system_quote)]
                if body:
                    system_parts.append(body)
                in_system = False
                system_quote = None
            else:
                system_parts.append(line)
            continue
        upper = stripped.upper()
        if upper.startswith("FROM "):
            source = stripped[5:].strip().strip('"')
            continue
        if upper.startswith("PARAMETER "):
            rest = stripped[10:].strip()
            if not rest:
                continue
            key, _, value = rest.partition(" ")
            key = key.strip()
            value = value.strip().strip('"')
            if not key:
                continue
            try:
                if "." in value:
                    parameters[key] = float(value)
                else:
                    parameters[key] = int(value)
            except ValueError:
                parameters[key] = value
            continue
        if upper.startswith("SYSTEM "):
            rest = stripped[7:].lstrip()
            if rest.startswith('"""') or rest.startswith("'''"):
                system_quote = rest[:3]
                remainder = rest[3:]
                if remainder.endswith(system_quote) and len(remainder) >= 3:
                    system_parts.append(remainder[: -len(system_quote)])
                else:
                    if remainder:
                        system_parts.append(remainder)
                    in_system = True
            elif rest.startswith('"') or rest.startswith("'"):
                system_quote = rest[0]
                remainder = rest[1:]
                if remainder.endswith(system_quote):
                    system_parts.append(remainder[:-1])
                else:
                    if remainder:
                        system_parts.append(remainder)
                    in_system = True
            else:
                system_parts.append(rest)

    result: dict[str, Any] = {}
    if source:
        result["from"] = source
    if parameters:
        result["parameters"] = parameters
    if system_parts:
        result["system"] = "\n".join(system_parts).strip()
    return result


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def create_model(
    client: httpx.Client,
    *,
    base_url: str,
    name: str,
    modelfile: str,
    timeout: float = 120.0,
) -> dict[str, Any]:
    parsed = _parse_modelfile(modelfile)
    source = parsed.get("from")
    if not isinstance(source, str) or not source:
        raise ClientError("ollama create requires a FROM line")
    source_path = Path(source)
    try:
        if source_path.is_file():
            digest = f"sha256:{_sha256_file(source_path)}"
            with source_path.open("rb") as handle:
                upload = client.post(
                    _url(base_url, f"/api/blobs/{digest}"),
                    content=handle,
                    headers={"Content-Length": str(source_path.stat().st_size)},
                    timeout=max(timeout, 600.0),
                )
            upload.raise_for_status()
            payload: dict[str, Any] = {
                "model": name,
                "files": {source_path.name: digest},
                "stream": False,
            }
        else:
            payload = {
                "model": name,
                "from": source,
                "stream": False,
            }
        if "parameters" in parsed:
            payload["parameters"] = parsed["parameters"]
        if "system" in parsed:
            payload["system"] = parsed["system"]
        response = client.post(_url(base_url, "/api/create"), json=payload, timeout=timeout)
        response.raise_for_status()
        data = response.json()
    except httpx.HTTPStatusError as exc:
        detail = exc.response.text.strip()
        raise ClientError(f"ollama create failed: {exc}; {detail}") from exc
    except httpx.HTTPError as exc:
        raise ClientError(f"ollama create failed: {exc}") from exc
    if not isinstance(data, dict):
        raise ClientError("ollama create returned a non-object body")
    return data


def unload_model(
    client: httpx.Client,
    *,
    base_url: str,
    model: str,
    timeout: float = 30.0,
) -> None:
    payload = {"model": model, "prompt": "", "keep_alive": 0, "stream": False}
    try:
        response = client.post(_url(base_url, "/api/generate"), json=payload, timeout=timeout)
        response.raise_for_status()
    except httpx.HTTPError as exc:
        raise ClientError(f"ollama unload failed: {exc}") from exc
