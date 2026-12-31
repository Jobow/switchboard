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
    fallback_reason: str | None = None
    score: int | None = None
    threshold: int | None = None
    reasons: tuple[str, ...] = ()
    context: dict[str, object] | None = None

    def explain_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "chosen": self.route,
            "score": self.score,
            "threshold": self.threshold,
            "reasons": list(self.reasons),
            "fallback": self.fallback,
        }
        if self.failed_side:
            payload["failed_side"] = self.failed_side
        if self.fallback_reason:
            payload["fallback_reason"] = self.fallback_reason
        if self.escalation_skipped:
            payload["escalation_skipped"] = self.escalation_skipped
        if self.context:
            payload["context"] = dict(self.context)
        return payload

    def as_dict(self) -> dict[str, str | int | float | bool | None | list[str]]:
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
            "fallback_reason": self.fallback_reason,
            "score": self.score,
            "threshold": self.threshold,
            "reasons": list(self.reasons),
            "explain": self.explain_dict(),  # type: ignore[dict-item]
        }
