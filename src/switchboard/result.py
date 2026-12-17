"""Shared result types for backend calls."""

from __future__ import annotations

from dataclasses import dataclass


class ClientError(RuntimeError):
    """Raised when a model server call fails or returns an empty answer."""


@dataclass(frozen=True)
class BackendResult:
    response: str
    model: str
    prompt_tokens: int
    completion_tokens: int


@dataclass(frozen=True)
class StreamDelta:
    """One streaming chunk. text/thinking are empty on the final summary chunk."""

    text: str = ""
    thinking: str = ""
    model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    done: bool = False


@dataclass(frozen=True)
class RouteResult:
    response: str
    route: str
    local_backend: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    latency_ms: float
    escalation_skipped: str | None
    fallback: bool = False
    failed_side: str | None = None

    def as_dict(self) -> dict[str, str | int | float | bool | None]:
        return {
            "response": self.response,
            "route": self.route,
            "local_backend": self.local_backend,
            "model": self.model,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "latency_ms": self.latency_ms,
            "escalation_skipped": self.escalation_skipped,
            "fallback": self.fallback,
            "failed_side": self.failed_side,
        }
