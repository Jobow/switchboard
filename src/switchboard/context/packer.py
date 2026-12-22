"""Assemble a budgeted prompt from history, summary, and retrieved docs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from switchboard.context.tokens import estimate_tokens

SUMMARY_ROLE_PREFIX = "Thread summary (earlier conversation):\n"
DOCS_HEADER = "Retrieved document context:\n"
DOCS_SYSTEM_HINT = (
    "Retrieved documents are included with the latest user message under "
    "'Retrieved document context'. Use every attached file, including a job "
    "description and a CV when both are present, to complete the user's "
    "task now (rewrite, align, summarize, extract, compare). Answer directly. "
    "Do not repeat the same sentence, and do not ask the user to paste or re-upload."
)
# Never let reply headroom consume more than this share of the window.
MAX_REPLY_SHARE = 0.35
MIN_INPUT_SHARE = 0.65


@dataclass(frozen=True)
class DocumentSnippet:
    attachment_id: str
    filename: str
    text: str
    token_estimate: int = 0


@dataclass(frozen=True)
class ContextPack:
    messages: list[dict[str, str]]
    explain: dict[str, Any]


def _msg_tokens(content: str) -> int:
    return estimate_tokens(content)


def _is_doc_clarifying_assistant(content: str) -> bool:
    """True when an assistant turn asks the user to supply/pick document parts."""
    lower = content.lower()
    asks = (
        "please review",
        "please provide",
        "please specify",
        "please upload",
        "please paste",
        "which sections",
        "sections of your",
        "would you like to include",
        "let me know which",
        "specify areas",
        "areas to adjust",
        "re-upload",
        "paste the",
        "send the document",
        "upload the",
    )
    docish = (
        "cv",
        "resume",
        "document",
        "attachment",
        "file",
        "pdf",
        "experience",
        "role",
    )
    if not any(a in lower for a in asks):
        return False
    return any(d in lower for d in docish)


def _drop_doc_clarifying_turns(
    turns: list[dict[str, str]],
) -> tuple[list[dict[str, str]], int]:
    """Remove assistant turns that re-ask for docs already retrieved."""
    kept: list[dict[str, str]] = []
    dropped = 0
    for turn in turns:
        if turn.get("role") == "assistant" and _is_doc_clarifying_assistant(
            turn.get("content") or ""
        ):
            dropped += 1
            continue
        kept.append(turn)
    return kept, dropped


def effective_input_budget(
    max_input_tokens: int, max_completion_tokens: int
) -> tuple[int, int]:
    """Return (input_budget, reply_reserved) with a floor for input tokens."""
    window = max(64, int(max_input_tokens))
    requested_reply = max(0, int(max_completion_tokens))
    max_reply = max(32, int(window * MAX_REPLY_SHARE))
    reply = min(requested_reply, max_reply) if requested_reply else 0
    min_input = max(256, int(window * MIN_INPUT_SHARE))
    budget = max(min_input, window - reply)
    budget = min(budget, window)
    reserved = window - budget
    return budget, reserved


def _pack_doc_parts(
    docs: list[DocumentSnippet],
    *,
    budget: int,
    used: int,
) -> tuple[list[str], int, int, int]:
    docs_included = 0
    docs_truncated = 0
    doc_parts: list[str] = []
    for doc in docs:
        body = doc.text.strip()
        if not body:
            continue
        header = f"--- {doc.filename} ---\n"
        piece = header + body
        cost = _msg_tokens(piece)
        if used + cost <= budget:
            doc_parts.append(piece)
            used += cost
            docs_included += 1
            continue
        remaining = budget - used - _msg_tokens(header) - 8
        if remaining < 32:
            docs_truncated += 1
            continue
        char_budget = max(32, remaining * 4)
        truncated = body[:char_budget] + "\n…[truncated]"
        piece = header + truncated
        cost = _msg_tokens(piece)
        if used + cost <= budget:
            doc_parts.append(piece)
            used += cost
            docs_included += 1
            docs_truncated += 1
        else:
            docs_truncated += 1
    return doc_parts, used, docs_included, docs_truncated


def pack_context(
    messages: list[dict[str, str]],
    *,
    docs: list[DocumentSnippet],
    summary: str | None,
    max_input_tokens: int,
    max_completion_tokens: int,
    recent_turns: int,
) -> ContextPack:
    """Pack system + latest user + docs + summary + recent turns within budget."""
    budget, reply_reserved = effective_input_budget(
        max_input_tokens, max_completion_tokens
    )

    system_msgs = [
        {"role": "system", "content": str(m.get("content") or "")}
        for m in messages
        if str(m.get("role") or "") == "system" and str(m.get("content") or "").strip()
    ][:1]

    turns = [
        {
            "role": str(m.get("role") or ""),
            "content": str(m.get("content") or ""),
        }
        for m in messages
        if str(m.get("role") or "") in {"user", "assistant"}
        and str(m.get("content") or "").strip()
    ]
    if recent_turns > 0 and len(turns) > recent_turns:
        dropped_by_cap = len(turns) - recent_turns
        turns = turns[-recent_turns:]
    else:
        dropped_by_cap = 0

    used = 0
    out: list[dict[str, str]] = []

    for sys_msg in system_msgs:
        content = sys_msg["content"]
        if docs:
            content = f"{content}\n\n{DOCS_SYSTEM_HINT}"
        cost = _msg_tokens(content)
        if used + cost > budget:
            break
        out.append({"role": "system", "content": content})
        used += cost

    if docs and not out:
        hint = {"role": "system", "content": DOCS_SYSTEM_HINT}
        cost = _msg_tokens(hint["content"])
        if used + cost <= budget:
            out.append(hint)
            used += cost

    latest_user: dict[str, str] | None = None
    earlier_turns = list(turns)
    for i in range(len(turns) - 1, -1, -1):
        if turns[i]["role"] == "user":
            latest_user = turns[i]
            earlier_turns = turns[:i] + turns[i + 1 :]
            break

    if latest_user is not None:
        cost = _msg_tokens(latest_user["content"])
        if used + cost <= budget:
            used += cost
        else:
            keep = max(32, (budget - used - 8) * 4)
            latest_user = {
                "role": "user",
                "content": latest_user["content"][:keep] + "\n…[truncated]",
            }
            used += _msg_tokens(latest_user["content"])

    clarifying_dropped = 0
    if docs and earlier_turns:
        earlier_turns, clarifying_dropped = _drop_doc_clarifying_turns(earlier_turns)

    docs_included = 0
    docs_truncated = 0
    doc_parts: list[str] = []
    if docs:
        # Prefer intact retrieved chunks over older chat turns.
        doc_parts, used, docs_included, docs_truncated = _pack_doc_parts(
            docs, budget=budget, used=used
        )

    summary_included = False
    clean_summary = (summary or "").strip()
    if clean_summary:
        summary_content = f"{SUMMARY_ROLE_PREFIX}{clean_summary}"
        cost = _msg_tokens(summary_content)
        if used + cost <= budget:
            if out and out[0]["role"] == "system":
                merged = f"{out[0]['content']}\n\n{summary_content}"
                delta = _msg_tokens(merged) - _msg_tokens(out[0]["content"])
                if used + delta <= budget:
                    out[0] = {"role": "system", "content": merged}
                    used += delta
                    summary_included = True
            else:
                out.append({"role": "user", "content": summary_content})
                used += cost
                summary_included = True

    selected_rev: list[dict[str, str]] = []
    dropped_turns = dropped_by_cap
    for turn in reversed(earlier_turns):
        cost = _msg_tokens(turn["content"])
        if used + cost > budget:
            dropped_turns += 1
            continue
        selected_rev.append(turn)
        used += cost
    selected = list(reversed(selected_rev))

    final_messages = list(out) + selected
    if latest_user is not None:
        user_content = latest_user["content"]
        if doc_parts:
            user_content = (
                DOCS_HEADER + "\n\n".join(doc_parts) + "\n\n" + user_content
            )
        final_messages.append({"role": "user", "content": user_content})
    elif doc_parts:
        final_messages.append(
            {
                "role": "user",
                "content": DOCS_HEADER + "\n\n".join(doc_parts),
            }
        )

    explain: dict[str, Any] = {
        "tokens_used": used,
        "budget": budget,
        "reply_reserved": reply_reserved,
        "dropped_turns": dropped_turns + clarifying_dropped,
        "summary_included": summary_included,
        "docs_included": docs_included,
        "docs_truncated": docs_truncated,
        "clarifying_dropped": clarifying_dropped,
    }
    return ContextPack(messages=final_messages, explain=explain)
