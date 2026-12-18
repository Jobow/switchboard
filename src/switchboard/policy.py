"""Choose a local backend or the cloud from the prompt. No I/O."""

from __future__ import annotations

from dataclasses import asdict, dataclass

from switchboard.config import SwitchboardConfig

FORCED_ROUTES = frozenset({"ollama", "unsloth", "cloud"})
CODE_FENCE = "```"
ATTACHMENT_MARKERS = ("Attached context:", "--- ")


class PolicyError(ValueError):
    """Raised when a route override is not allowed."""


@dataclass(frozen=True)
class ScoreBreakdown:
    """Explainable auto-route score."""

    score: int
    reasons: tuple[str, ...]
    threshold: int

    def as_dict(self) -> dict[str, object]:
        return {
            "score": self.score,
            "reasons": list(self.reasons),
            "threshold": self.threshold,
        }


@dataclass(frozen=True)
class RouteDecision:
    """Final route choice plus explain payload for API/UI."""

    chosen: str
    score: int
    threshold: int
    reasons: tuple[str, ...]
    escalation_skipped: str | None = None

    def explain_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "chosen": self.chosen,
            "score": self.score,
            "threshold": self.threshold,
            "reasons": list(self.reasons),
        }
        if self.escalation_skipped:
            payload["escalation_skipped"] = self.escalation_skipped
        return payload


def analyze_prompt(
    prompt: str,
    config: SwitchboardConfig,
    *,
    message_count: int = 1,
    profile: str | None = None,
    has_attachments: bool | None = None,
) -> ScoreBreakdown:
    """Higher score means more likely to escalate to cloud."""
    score = 0
    reasons: list[str] = []
    length = len(prompt)
    if length > config.max_local_chars:
        score += 4
        reasons.append("length")
    elif length > config.max_local_chars // 2:
        score += 2
        reasons.append("length")
    if CODE_FENCE in prompt:
        score += 4
        reasons.append("code_fence")
    lowered = prompt.lower()
    cue_hits = sum(1 for cue in config.cues if cue.lower() in lowered)
    if cue_hits:
        score += min(cue_hits * 2, 4)
        reasons.append("cues")
    if message_count > 4:
        score += config.history_weight
        if config.history_weight > 0:
            reasons.append("history")
    elif message_count > 2 and config.history_weight > 0:
        score += max(1, config.history_weight // 2)
        reasons.append("history")

    attached = (
        has_attachments
        if has_attachments is not None
        else any(marker in prompt for marker in ATTACHMENT_MARKERS)
    )
    if attached:
        # File excerpts stall small local models on prompt eval — prefer cloud
        # whenever attached context is present (not only huge bodies).
        if length > config.max_local_chars // 3 or CODE_FENCE in prompt:
            score += max(4, config.cloud_score_threshold)
            reasons.append("attachments")
        else:
            score += 2
            reasons.append("attachments")

    profile_name = (profile or "").strip().lower()
    if profile_name == "code" and (
        CODE_FENCE in prompt or length > config.max_local_chars // 2
    ):
        score += 2
        reasons.append("profile")

    # Deduplicate while preserving order
    unique_reasons = tuple(dict.fromkeys(reasons))
    return ScoreBreakdown(
        score=score,
        reasons=unique_reasons,
        threshold=int(config.cloud_score_threshold),
    )


def score_prompt(
    prompt: str,
    config: SwitchboardConfig,
    *,
    message_count: int = 1,
    profile: str | None = None,
    has_attachments: bool | None = None,
) -> int:
    """Higher score means more likely to escalate to cloud."""
    return analyze_prompt(
        prompt,
        config,
        message_count=message_count,
        profile=profile,
        has_attachments=has_attachments,
    ).score


def choose_route(
    prompt: str,
    config: SwitchboardConfig,
    route: str = "auto",
    *,
    message_count: int = 1,
    profile: str | None = None,
    has_attachments: bool | None = None,
) -> str:
    """Return ollama, unsloth, or cloud. Forced routes ignore the prompt."""
    return decide_route(
        prompt,
        config,
        route=route,
        message_count=message_count,
        profile=profile,
        has_attachments=has_attachments,
    ).chosen


def decide_route(
    prompt: str,
    config: SwitchboardConfig,
    route: str = "auto",
    *,
    message_count: int = 1,
    profile: str | None = None,
    has_attachments: bool | None = None,
) -> RouteDecision:
    """Return a route decision with score/reasons for explainability."""
    threshold = int(config.cloud_score_threshold)
    if route != "auto":
        if route not in FORCED_ROUTES:
            raise PolicyError(
                f"route must be auto, ollama, unsloth, or cloud; got {route!r}"
            )
        return RouteDecision(
            chosen=route,
            score=0,
            threshold=threshold,
            reasons=("forced",),
        )
    if config.local_first:
        return RouteDecision(
            chosen=config.local_backend,
            score=0,
            threshold=threshold,
            reasons=("local_first",),
        )
    breakdown = analyze_prompt(
        prompt,
        config,
        message_count=message_count,
        profile=profile,
        has_attachments=has_attachments,
    )
    chosen = (
        "cloud"
        if breakdown.score >= breakdown.threshold
        else config.local_backend
    )
    return RouteDecision(
        chosen=chosen,
        score=breakdown.score,
        threshold=breakdown.threshold,
        reasons=breakdown.reasons,
    )


def decision_as_dict(decision: RouteDecision) -> dict[str, object]:
    """Serialize without dataclasses dependency at call sites."""
    return asdict(decision) | {
        "reasons": list(decision.reasons),
        "escalation_skipped": decision.escalation_skipped,
    }
