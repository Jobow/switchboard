"""Local MCP tools for the hybrid router. Unsloth is not exposed."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import httpx
from mcp.server.mcpserver import MCPServer

from hybridllm.config import HybridConfig, load_config
from hybridllm.redact import redact_secrets
from hybridllm.router import route_prompt
from hybridllm.status import router_status

MCP_ROUTES = frozenset({"", "auto", "ollama", "cloud"})

mcp = MCPServer("hybridllm")


def format_route_reply(
    *,
    answer: str,
    route: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
    latency_ms: float,
    failed_side: str | None,
) -> str:
    routing = f"Routing: {route}, {model}"
    if failed_side:
        routing = f"{routing}, fallback from {failed_side}"
    total = prompt_tokens + completion_tokens
    tokens = (
        f"Tokens: prompt {prompt_tokens}, completion {completion_tokens}, "
        f"total {total}, latency {latency_ms:.1f} ms"
    )
    return f"{answer}\n{routing}\n{tokens}"


def _mcp_config(config: HybridConfig | None) -> HybridConfig:
    settings = config if config is not None else load_config()
    if settings.local_backend == "ollama":
        return settings
    return replace(settings, local_backend="ollama")


def router_status_tool(
    *,
    config: HybridConfig | None = None,
    http_client: httpx.Client | None = None,
) -> str:
    settings: HybridConfig | None = config
    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    try:
        settings = _mcp_config(config)
        return redact_secrets(router_status(settings, client), settings.cloud_api_key)
    except Exception as exc:
        key = settings.cloud_api_key if settings is not None else ""
        return redact_secrets(f"Error: {exc}", key)
    finally:
        if owns_client:
            client.close()


def route_prompt_tool(
    prompt: str,
    route: str = "",
    *,
    config: HybridConfig | None = None,
    http_client: httpx.Client | None = None,
    runs_dir: Path | str | None = None,
) -> str:
    settings: HybridConfig | None = config
    try:
        settings = _mcp_config(config)
        chosen = route.strip() or "auto"
        if chosen not in MCP_ROUTES:
            return redact_secrets(
                f"Error: route must be ollama or cloud; got {chosen!r}",
                settings.cloud_api_key,
            )
        result = route_prompt(
            prompt,
            route=chosen,
            config=settings,
            http_client=http_client,
            runs_dir=runs_dir,
        )
    except Exception as exc:
        key = settings.cloud_api_key if settings is not None else ""
        return redact_secrets(f"Error: {exc}", key)
    reply = format_route_reply(
        answer=result.response,
        route=result.route,
        model=result.model,
        prompt_tokens=result.prompt_tokens,
        completion_tokens=result.completion_tokens,
        latency_ms=result.latency_ms,
        failed_side=result.failed_side,
    )
    return redact_secrets(reply, settings.cloud_api_key)


@mcp.tool(name="router_status")
def router_status_mcp() -> str:
    """Report whether Ollama and the cloud are reachable, without generating."""
    return router_status_tool()


@mcp.tool(name="route_prompt")
def route_prompt_mcp(prompt: str, route: str = "") -> str:
    """Route a prompt to Ollama or the cloud. Optional route is ollama or cloud."""
    return route_prompt_tool(prompt, route=route)


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
