"""Choose a local backend or the cloud from the prompt. No I/O."""

from __future__ import annotations

from switchboard.config import SwitchboardConfig

FORCED_ROUTES = frozenset({"ollama", "unsloth", "cloud"})
CODE_FENCE = "```"


class PolicyError(ValueError):
    """Raised when a route override is not allowed."""


def score_prompt(
    prompt: str,
    config: SwitchboardConfig,
    *,
    message_count: int = 1,
) -> int:
    """Higher score means more likely to escalate to cloud."""
    score = 0
    length = len(prompt)
    if length > config.max_local_chars:
        score += 4
    elif length > config.max_local_chars // 2:
        score += 2
    if CODE_FENCE in prompt:
        score += 4
    lowered = prompt.lower()
    cue_hits = sum(1 for cue in config.cues if cue.lower() in lowered)
    score += min(cue_hits * 2, 4)
    if message_count > 4:
        score += config.history_weight
    elif message_count > 2 and config.history_weight > 0:
        score += max(1, config.history_weight // 2)
    return score


def choose_route(
    prompt: str,
    config: SwitchboardConfig,
    route: str = "auto",
    *,
    message_count: int = 1,
) -> str:
    """Return ollama, unsloth, or cloud. Forced routes ignore the prompt."""
    if route != "auto":
        if route not in FORCED_ROUTES:
            raise PolicyError(
                f"route must be auto, ollama, unsloth, or cloud; got {route!r}"
            )
        return route
    if config.local_first:
        return config.local_backend
    if score_prompt(prompt, config, message_count=message_count) >= config.cloud_score_threshold:
        return "cloud"
    return config.local_backend
