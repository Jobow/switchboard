"""Ollama HTTP client. Chat is non-streaming."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import httpx

from hybridllm.result import BackendResult, ClientError


def _url(base_url: str, path: str) -> str:
    return f"{base_url.rstrip('/')}{path}"


def chat(
    client: httpx.Client,
    *,
    base_url: str,
    model: str,
    prompt: str,
    timeout: float = 120.0,
) -> BackendResult:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
    }
    try:
        response = client.post(_url(base_url, "/api/chat"), json=payload, timeout=timeout)
        response.raise_for_status()
        data = response.json()
    except httpx.HTTPError as exc:
        raise ClientError(f"ollama chat failed: {exc}") from exc
    except ValueError as exc:
        raise ClientError("ollama chat returned invalid JSON") from exc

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
    for line in modelfile.splitlines():
        stripped = line.strip()
        if stripped.upper().startswith("FROM "):
            source = stripped[5:].strip().strip('"')
            if source:
                return source
    raise ClientError("ollama create requires a FROM line")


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
    source = _modelfile_from(modelfile)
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
            payload = {"model": name, "from": source, "stream": False}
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
