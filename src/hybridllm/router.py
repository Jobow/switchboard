"""Route one prompt to Ollama or the cloud, then log the result."""

from __future__ import annotations

import time
from pathlib import Path

import httpx

from hybridllm.clients import ollama, openai_compat
from hybridllm.config import HybridConfig, load_config
from hybridllm.log import append_failure, append_run
from hybridllm.policy import choose_route
from hybridllm.redact import redact_secrets
from hybridllm.result import BackendResult, RouteResult

START_COMMANDS = {
    "ollama": "Start Ollama, then run .\\scripts\\check-ollama.ps1",
    "unsloth": "Run hybridllm local stop, then python -m hybridllm.unsloth_serve from .venv-unsloth",
}


class RouterError(RuntimeError):
    """Raised when routing cannot produce a model response."""


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _safe_error(exc: Exception, config: HybridConfig) -> str:
    return redact_secrets(str(exc), config.cloud_api_key)


def _timeout_for(target: str, config: HybridConfig) -> float:
    if target == "cloud":
        return float(config.cloud_timeout_s)
    return float(config.ollama_timeout_s)


def _other_side(target: str) -> str | None:
    if target == "ollama":
        return "cloud"
    if target == "cloud":
        return "ollama"
    return None


def _call_target(
    target: str,
    prompt: str,
    config: HybridConfig,
    client: httpx.Client,
) -> BackendResult:
    timeout = _timeout_for(target, config)
    if target == "ollama":
        return ollama.chat(
            client,
            base_url=config.ollama_base_url,
            model=config.ollama_model,
            prompt=prompt,
            timeout=timeout,
        )
    if target == "unsloth":
        return openai_compat.chat(
            client,
            base_url=config.unsloth_base_url,
            model=config.unsloth_model,
            prompt=prompt,
            timeout=timeout,
        )
    if target == "cloud":
        if not config.cloud_configured:
            raise RouterError("cloud is unconfigured; set HYBRID_CLOUD_API_KEY")
        return openai_compat.chat(
            client,
            base_url=config.cloud_base_url,
            model=config.cloud_model,
            prompt=prompt,
            api_key=config.cloud_api_key,
            timeout=timeout,
        )
    raise RouterError(f"unknown route target: {target}")


def _down_error(target: str, cause: Exception, config: HybridConfig) -> RouterError:
    command = START_COMMANDS.get(target, "Start the selected server")
    detail = _safe_error(cause, config)
    if target == "cloud":
        return RouterError(f"cloud is unavailable. ({detail})")
    return RouterError(f"{target} is unavailable. {command}. ({detail})")


def route_prompt(
    prompt: str,
    route: str = "auto",
    *,
    config: HybridConfig | None = None,
    http_client: httpx.Client | None = None,
    runs_dir: Path | str | None = None,
) -> RouteResult:
    settings = config if config is not None else load_config()
    chosen = choose_route(prompt, settings, route=route)
    skipped: str | None = None
    if chosen == "cloud" and not settings.cloud_configured:
        chosen = settings.local_backend
        skipped = "cloud_unconfigured"
    elif not settings.cloud_configured:
        skipped = "cloud_unconfigured"

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    log_dir = Path(runs_dir) if runs_dir is not None else _repo_root() / settings.runs_dir
    started = time.perf_counter()
    used = chosen
    failed_side: str | None = None
    fallback = False
    try:
        try:
            backend = _call_target(chosen, prompt, settings, client)
        except Exception as first_exc:
            other = _other_side(chosen)
            can_fallback = other == "ollama" or (
                other == "cloud" and settings.cloud_configured
            )
            if not can_fallback or other is None:
                error = _down_error(chosen, first_exc, settings)
                append_failure(
                    runs_dir=log_dir,
                    prompt=prompt,
                    route=chosen,
                    error=str(error),
                    fallback=False,
                    failed_side=chosen,
                    secrets=(settings.cloud_api_key,),
                )
                raise error from first_exc
            try:
                backend = _call_target(other, prompt, settings, client)
            except Exception as second_exc:
                error = RouterError(
                    f"{chosen} failed, then {other} failed. "
                    f"({_safe_error(first_exc, settings)}; {_safe_error(second_exc, settings)})"
                )
                append_failure(
                    runs_dir=log_dir,
                    prompt=prompt,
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
        prompt=prompt,
        secrets=(settings.cloud_api_key,),
    )
    return result
