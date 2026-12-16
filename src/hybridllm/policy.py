"""Choose a local backend or the cloud from the prompt. No I/O."""

from __future__ import annotations

from hybridllm.config import HybridConfig

FORCED_ROUTES = frozenset({"ollama", "unsloth", "cloud"})
CODE_FENCE = "```"


class PolicyError(ValueError):
    """Raised when a route override is not allowed."""


def _needs_cloud(prompt: str, config: HybridConfig) -> bool:
    if len(prompt) > config.max_local_chars:
        return True
    if CODE_FENCE in prompt:
        return True
    lowered = prompt.lower()
    return any(cue.lower() in lowered for cue in config.cues)


def choose_route(prompt: str, config: HybridConfig, route: str = "auto") -> str:
    """Return ollama, unsloth, or cloud. Forced routes ignore the prompt."""
    if route != "auto":
        if route not in FORCED_ROUTES:
            raise PolicyError(f"route must be auto, ollama, unsloth, or cloud; got {route!r}")
        return route
    if config.local_first:
        return config.local_backend
    if _needs_cloud(prompt, config):
        return "cloud"
    return config.local_backend
