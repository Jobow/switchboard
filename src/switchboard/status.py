"""Check Ollama and the cloud without generating a model answer."""

from __future__ import annotations

from typing import Any

import httpx

from switchboard.clients import ollama, openai_compat
from switchboard.config import SwitchboardConfig
from switchboard.redact import redact_secrets
from switchboard.result import ClientError


def probe_unsloth(
    client: httpx.Client, config: SwitchboardConfig
) -> tuple[bool, str]:
    url = openai_compat.models_url(config.unsloth_base_url)
    try:
        response = client.get(url, timeout=float(config.status_timeout_s))
        response.raise_for_status()
    except httpx.HTTPError as exc:
        return False, redact_secrets(str(exc), config.cloud_api_key)
    return True, config.unsloth_model


def _cloud_reachable(
    client: httpx.Client, config: SwitchboardConfig
) -> tuple[bool, str]:
    if not config.cloud_configured:
        return False, "missing SWITCHBOARD_CLOUD_API_KEY"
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
    config: SwitchboardConfig,
    http_client: httpx.Client,
) -> str:
    payload = status_payload(config, http_client)
    ollama_line = (
        f"ollama: up ({payload['ollama']['model']}; "
        f"{', '.join(payload['ollama']['models']) or 'no models'})"
        if payload["ollama"]["up"]
        else f"ollama: down ({payload['ollama']['detail']})"
    )
    unsloth_line = (
        f"unsloth: up ({payload['unsloth']['model']})"
        if payload["unsloth"]["up"]
        else f"unsloth: down ({payload['unsloth']['detail']})"
    )
    cloud_line = (
        f"cloud: up ({payload['cloud']['model']})"
        if payload["cloud"]["up"]
        else f"cloud: down ({payload['cloud']['detail']})"
    )
    return f"{ollama_line}\n{unsloth_line}\n{cloud_line}"


def status_payload(
    config: SwitchboardConfig,
    http_client: httpx.Client,
) -> dict[str, Any]:
    try:
        names = ollama.list_models(
            http_client,
            base_url=config.ollama_base_url,
            timeout=float(config.status_timeout_s),
        )
        ollama_info = {
            "up": True,
            "model": config.ollama_model,
            "models": names,
            "detail": "",
        }
    except (ClientError, ValueError) as exc:
        ollama_info = {
            "up": False,
            "model": config.ollama_model,
            "models": [],
            "detail": redact_secrets(str(exc), config.cloud_api_key),
        }

    unsloth_up, unsloth_detail = probe_unsloth(http_client, config)
    cloud_up, cloud_detail = _cloud_reachable(http_client, config)
    return {
        "auth_enabled": config.auth_enabled,
        "local_backend": config.local_backend,
        "local_first": config.local_first,
        "ollama": ollama_info,
        "unsloth": {
            "up": unsloth_up,
            "model": config.unsloth_model,
            "detail": "" if unsloth_up else unsloth_detail,
        },
        "cloud": {
            "up": cloud_up,
            "model": config.cloud_model,
            "configured": config.cloud_configured,
            "detail": "" if cloud_up else cloud_detail,
        },
        "profiles": {
            name: {
                "temperature": profile.temperature,
                "max_completion_tokens": profile.max_completion_tokens,
            }
            for name, profile in config.profiles.items()
        },
        "uploads": {"max_bytes": config.max_upload_bytes},
    }
