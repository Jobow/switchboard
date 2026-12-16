"""OpenAI-compatible chat client used for Unsloth and the cloud."""

from __future__ import annotations

import httpx

from hybridllm.result import BackendResult, ClientError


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


def chat(
    client: httpx.Client,
    *,
    base_url: str,
    model: str,
    prompt: str,
    api_key: str = "",
    timeout: float = 120.0,
) -> BackendResult:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
    }
    url = chat_completions_url(base_url)
    try:
        response = client.post(url, json=payload, headers=headers, timeout=timeout)
        response.raise_for_status()
        data = response.json()
    except httpx.HTTPError as exc:
        raise ClientError(f"openai-compatible chat failed: {exc}") from exc
    except ValueError as exc:
        raise ClientError("openai-compatible chat returned invalid JSON") from exc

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
