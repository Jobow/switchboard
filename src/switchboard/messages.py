"""Helpers for chat message lists."""

from __future__ import annotations

from switchboard.system_prompt import SYSTEM_PROMPT

MAX_HISTORY_MESSAGES = 20
ALLOWED_ROLES = frozenset({"system", "user", "assistant"})
ATTACHMENT_CONTEXT_MARKER = "Attached context:"
# Keep local prompt-eval snappy; cloud still gets the full stored excerpt.
LOCAL_ATTACHMENT_EXCERPT_CHARS = 1400


def normalize_messages(
    messages: list[dict[str, str]] | None,
    *,
    prompt: str | None = None,
    system_prompt: str = SYSTEM_PROMPT,
    max_history: int = MAX_HISTORY_MESSAGES,
) -> list[dict[str, str]]:
    """Build a model-ready message list with optional system prompt and history cap."""
    cleaned: list[dict[str, str]] = []
    if messages:
        for item in messages:
            role = str(item.get("role", "")).strip()
            content = str(item.get("content", ""))
            if role not in ALLOWED_ROLES or not content.strip():
                continue
            cleaned.append({"role": role, "content": content})
    elif prompt is not None and prompt.strip():
        cleaned.append({"role": "user", "content": prompt})
    else:
        raise ValueError("messages or prompt is required")

    non_system = [m for m in cleaned if m["role"] != "system"]
    if max_history > 0 and len(non_system) > max_history:
        non_system = non_system[-max_history:]

    has_system = any(m["role"] == "system" for m in cleaned)
    out: list[dict[str, str]] = []
    if system_prompt.strip() and not has_system:
        out.append({"role": "system", "content": system_prompt})
    elif has_system:
        # Keep the first system message only, then capped history.
        for m in cleaned:
            if m["role"] == "system":
                out.append(m)
                break
    out.extend(non_system)
    return out


def last_user_text(messages: list[dict[str, str]]) -> str:
    for item in reversed(messages):
        if item.get("role") == "user" and str(item.get("content", "")).strip():
            return str(item["content"])
    return ""


def truncate_attachment_excerpts(
    messages: list[dict[str, str]],
    max_excerpt_chars: int = LOCAL_ATTACHMENT_EXCERPT_CHARS,
) -> list[dict[str, str]]:
    """Return a copy with Attached context bodies capped for local models."""
    if max_excerpt_chars < 1:
        return [dict(item) for item in messages]
    out: list[dict[str, str]] = []
    for item in messages:
        role = str(item.get("role", ""))
        content = str(item.get("content", ""))
        if role != "user" or ATTACHMENT_CONTEXT_MARKER not in content:
            out.append({"role": role, "content": content})
            continue
        head, marker, rest = content.partition(ATTACHMENT_CONTEXT_MARKER)
        body = rest
        if len(body) > max_excerpt_chars:
            body = f"{body[:max_excerpt_chars]}\n…[truncated for local]"
        out.append({"role": role, "content": f"{head}{marker}{body}"})
    return out
