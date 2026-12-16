"""Check Ollama and the cloud without generating a model answer."""

from __future__ import annotations

import httpx

from hybridllm.clients import ollama, openai_compat
from hybridllm.config import HybridConfig
from hybridllm.redact import redact_secrets
from hybridllm.result import ClientError


def _cloud_reachable(
    client: httpx.Client, config: HybridConfig
) -> tuple[bool, str]:
    if not config.cloud_configured:
        return False, "missing HYBRID_CLOUD_API_KEY"
    url = openai_compat.models_url(config.cloud_base_url)
    headers = {"Authorization": f"Bearer {config.cloud_api_key}"}
    try:
        response = client.get(url, headers=headers, timeout=float(config.status_timeout_s))
        response.raise_for_status()
    except httpx.HTTPError as exc:
        detail = redact_secrets(str(exc), config.cloud_api_key)
        return False, detail
    return True, config.cloud_model


def router_status(
    config: HybridConfig,
    http_client: httpx.Client,
) -> str:
    try:
        names = ollama.list_models(
            http_client,
            base_url=config.ollama_base_url,
            timeout=float(config.status_timeout_s),
        )
        ollama_line = f"ollama: up ({config.ollama_model}; {', '.join(names) or 'no models'})"
    except (ClientError, ValueError) as exc:
        ollama_line = f"ollama: down ({redact_secrets(str(exc), config.cloud_api_key)})"

    cloud_up, cloud_detail = _cloud_reachable(http_client, config)
    cloud_line = (
        f"cloud: up ({config.cloud_model})"
        if cloud_up
        else f"cloud: down ({cloud_detail})"
    )
    return f"{ollama_line}\n{cloud_line}"
