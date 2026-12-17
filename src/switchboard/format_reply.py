"""Human-readable route reply shared by CLI and HTTP consumers."""

from __future__ import annotations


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
