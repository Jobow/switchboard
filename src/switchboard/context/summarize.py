"""Rolling thread summaries when history exceeds a token trigger."""

from __future__ import annotations

from typing import Any, Callable

from switchboard.context.followup import is_failed_document_stub
from switchboard.context.tokens import estimate_tokens

SummarizeFn = Callable[[str], str]


def turns_token_estimate(messages: list[dict[str, Any]]) -> int:
    total = 0
    for item in messages:
        if str(item.get("role") or "") in {"user", "assistant"}:
            total += estimate_tokens(str(item.get("content") or ""))
    return total


def should_refresh_summary(
    messages: list[dict[str, Any]],
    *,
    summary_up_to_seq: int,
    trigger_tokens: int,
) -> bool:
    """True when unsummarized turns exceed the token trigger."""
    turns = [
        m
        for m in messages
        if str(m.get("role") or "") in {"user", "assistant"}
    ]
    if not turns:
        return False
    # Messages without seq are treated by list index (1-based).
    unsummarized: list[dict[str, Any]] = []
    for index, item in enumerate(turns, start=1):
        seq = int(item.get("seq") or index)
        if seq > summary_up_to_seq:
            unsummarized.append(item)
    if not unsummarized:
        return False
    return turns_token_estimate(unsummarized) >= max(1, int(trigger_tokens))


def build_summary_prompt(
    messages: list[dict[str, Any]],
    *,
    prior_summary: str | None,
    up_to_seq: int,
) -> str:
    turns = [
        m
        for m in messages
        if str(m.get("role") or "") in {"user", "assistant"}
    ]
    lines: list[str] = []
    if prior_summary and prior_summary.strip():
        lines.append(f"Prior summary:\n{prior_summary.strip()}\n")
    lines.append("New turns to fold in:")
    for index, item in enumerate(turns, start=1):
        seq = int(item.get("seq") or index)
        if seq <= up_to_seq:
            continue
        role = str(item.get("role") or "user")
        content = str(item.get("content") or "").strip()
        if not content:
            continue
        lines.append(f"{role}: {content[:1200]}")
    lines.append(
        "\nWrite an updated concise summary of the conversation so far. "
        "Keep facts, decisions, open questions, and the latest assistant draft. "
        "Prefer that latest draft over earlier failed or placeholder attempts. "
        "No preamble."
    )
    return "\n".join(lines)


def extractive_fallback_summary(
    messages: list[dict[str, Any]],
    *,
    max_chars: int = 1200,
) -> str:
    """Deterministic summary when the model call is unavailable."""
    turns: list[tuple[str, str]] = []
    for item in messages:
        role = str(item.get("role") or "")
        if role not in {"user", "assistant"}:
            continue
        content = str(item.get("content") or "").strip()
        if not content:
            continue
        turns.append((role, content))
    last_assistant = -1
    for index in range(len(turns) - 1, -1, -1):
        if turns[index][0] != "assistant":
            continue
        if is_failed_document_stub(turns[index][1]):
            continue
        last_assistant = index
        break
    parts: list[str] = []
    for index, (role, content) in enumerate(turns):
        head = 800 if index == last_assistant else 240
        parts.append(f"{role}: {content[:head]}")
    while parts and len(" | ".join(parts)) > max_chars:
        if len(parts) == 1:
            return parts[0][: max(0, max_chars - 1)] + "…"
        parts.pop(0)
    return " | ".join(parts)


def refresh_summary(
    messages: list[dict[str, Any]],
    *,
    prior_summary: str | None,
    summary_up_to_seq: int,
    trigger_tokens: int,
    summarize: SummarizeFn | None = None,
) -> tuple[str, int] | None:
    """Return (new_summary, new_up_to_seq) or None if no refresh needed."""
    if not should_refresh_summary(
        messages,
        summary_up_to_seq=summary_up_to_seq,
        trigger_tokens=trigger_tokens,
    ):
        return None
    turns = [
        m
        for m in messages
        if str(m.get("role") or "") in {"user", "assistant"}
    ]
    new_seq = 0
    for index, item in enumerate(turns, start=1):
        new_seq = max(new_seq, int(item.get("seq") or index))
    prompt = build_summary_prompt(
        messages, prior_summary=prior_summary, up_to_seq=summary_up_to_seq
    )
    if summarize is not None:
        try:
            text = summarize(prompt).strip()
            if text:
                return text, new_seq
        except Exception:
            pass
    return extractive_fallback_summary(messages), new_seq
