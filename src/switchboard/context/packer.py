"""Assemble a budgeted prompt from history, summary, and retrieved docs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from switchboard.context.followup import (
    has_template_placeholders,
    is_analysis_request,
    is_document_request,
    is_analysis_draft,
    is_failed_document_stub,
    needs_source_coverage,
    repair_draft_from_sources,
    should_pin_latest_draft,
)
from switchboard.context.tokens import estimate_tokens

SUMMARY_ROLE_PREFIX = "Thread summary (earlier conversation):\n"
DOCS_HEADER = "Retrieved document context:\n"
DOC_USER_REMINDER = (
    "The attached files are already included above. "
    "Answer from those files now. "
    "Do not ask the user to paste, upload, or provide the document."
)
ANALYSIS_USER_REMINDER = (
    "Analyze the attached files. Reply with findings, strengths, and gaps. "
    "Do not rewrite the file. Do not restate it section by section."
)
ANALYSIS_FORMAT_LINE = (
    "Start with Findings, then Strengths, then Gaps. "
    "Do not copy the file's section headings."
)
ANALYSIS_REPAIR_PROMPT = (
    "That reply restated the attached file. Analyze it instead. "
    "Start with Findings, then Strengths, then Gaps. "
    "Do not copy the file's section headings."
)
REWRITE_USER_REMINDER = (
    "Rewrite or refine the attached file from the source facts. "
    "Keep every real employer, role, date, and education entry. "
    "Do not replace the rewrite with findings-only commentary."
)
DOCS_SYSTEM_HINT = (
    "Retrieved documents are included with the latest user message under "
    "'Retrieved document context'. Use every attached file, including a job "
    "description and a CV when both are present, to complete the user's "
    "task now (rewrite, align, summarize, extract, compare). Answer directly. "
    "If the user asks to export or rewrite 'this', use the latest assistant "
    "draft together with the attached source files. Copy education, employers, "
    "and dates from the source CV. If the draft has placeholders such as "
    "University Name or [Graduation Date], replace them with the source facts. "
    "Do not copy job-ad requirements as the candidate's own qualifications. "
    "Do not invent placeholders. Write each section once. Do not repeat "
    "Education or any other section. Do not restate the document after "
    "answering, and do not ask the user to paste or re-upload."
)
ANALYSIS_SYSTEM_HINT = (
    "Retrieved documents are included with the latest user message under "
    "'Retrieved document context'. Use every attached file to answer the "
    "user's question. If they ask to analyze, review, summarize, or look into "
    "a file, give findings, strengths, and gaps. Do not rewrite the file as a "
    "new CV or standalone document. Do not restate the whole document. Write "
    "each point once. Copy facts such as education, employers, and dates from "
    "the source. Do not copy the file's section headings. Do not invent "
    "placeholders, and do not ask the user to paste or re-upload."
)
# Leave room for at least one retrieved chunk after pinning a draft.
PINNED_DRAFT_DOC_FLOOR = 256
# Never let reply headroom consume more than this share of the window.
MAX_REPLY_SHARE = 0.35
MIN_INPUT_SHARE = 0.65
# Document drafts request the long cap; keep that length on the 4096 local window.
DOCUMENT_REPLY_TOKENS = 2048
LOCAL_DOCUMENT_WINDOW = 4096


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
    max_input_tokens: int,
    max_completion_tokens: int,
    *,
    document_reply: bool = False,
) -> tuple[int, int]:
    """Return (input_budget, reply_reserved) with a floor for input tokens."""
    window = max(64, int(max_input_tokens))
    requested_reply = max(0, int(max_completion_tokens))
    if (
        document_reply
        and requested_reply >= DOCUMENT_REPLY_TOKENS
        and window >= LOCAL_DOCUMENT_WINDOW
    ):
        reply = min(requested_reply, DOCUMENT_REPLY_TOKENS, window - 256)
        budget = window - reply
        return budget, reply
    max_reply = max(32, int(window * MAX_REPLY_SHARE))
    reply = min(requested_reply, max_reply) if requested_reply else 0
    min_input = max(256, int(window * MIN_INPUT_SHARE))
    budget = max(min_input, window - reply)
    budget = min(budget, window)
    reserved = window - budget
    return budget, reserved


def _docs_reserve_tokens(docs: list[DocumentSnippet]) -> int:
    total = 0
    for doc in docs:
        body = doc.text.strip()
        if not body:
            continue
        total += _msg_tokens(f"--- {doc.filename} ---\n{body}")
    return total


def _pin_latest_assistant_draft(
    earlier_turns: list[dict[str, str]],
    *,
    latest_user: dict[str, str] | None,
    docs: list[DocumentSnippet],
    budget: int,
    used: int,
) -> tuple[list[dict[str, str]], dict[str, str] | None, int, bool]:
    """Reserve the latest assistant draft before docs on referential follow-ups."""
    if (
        latest_user is None
        or not earlier_turns
        or not should_pin_latest_draft(latest_user["content"])
    ):
        return earlier_turns, None, used, False

    remaining = list(earlier_turns)
    for index in range(len(remaining) - 1, -1, -1):
        if remaining[index]["role"] != "assistant":
            continue
        if is_failed_document_stub(remaining[index]["content"]):
            continue
        if is_analysis_draft(remaining[index]["content"]):
            continue
        candidate = remaining[index]
        remaining = remaining[:index] + remaining[index + 1 :]
        doc_floor = 0
        if docs:
            estimated = _docs_reserve_tokens(docs)
            max_floor = max(0, budget - used - 32)
            doc_floor = min(max(PINNED_DRAFT_DOC_FLOOR, estimated), max_floor)
        available = budget - used - doc_floor
        content = candidate["content"]
        if docs and has_template_placeholders(content):
            source_text = _education_source_text(docs)
            content = repair_draft_from_sources(content, source_text)
        repaired = content
        cost = _msg_tokens(content)
        if cost > available:
            if available < 32:
                return remaining + [candidate], None, used, False
            keep = max(32, (available - 8) * 4)
            content = repaired[:keep] + "\n…[truncated]"
            cost = _msg_tokens(content)
            while cost > available and keep > 32:
                keep = max(32, keep - 16)
                content = repaired[:keep] + "\n…[truncated]"
                cost = _msg_tokens(content)
        if 0 < cost <= available:
            return remaining, {"role": "assistant", "content": content}, used + cost, True
        return remaining + [candidate], None, used, False
    return remaining, None, used, False


def _education_source_text(docs: list[DocumentSnippet]) -> str:
    cv_docs = [
        doc
        for doc in docs
        if any(token in doc.filename.lower() for token in ("cv", "resume", "curriculum"))
    ]
    ordered = cv_docs or docs
    return "\n".join(doc.text for doc in ordered)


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
    latest_query = ""
    for item in reversed(messages):
        if str(item.get("role") or "") == "user":
            latest_query = str(item.get("content") or "")
            break
    document_reply = is_document_request(latest_query)
    rewrite_reply = document_reply or needs_source_coverage(latest_query)
    docs_hint = DOCS_SYSTEM_HINT if rewrite_reply else ANALYSIS_SYSTEM_HINT
    budget, reply_reserved = effective_input_budget(
        max_input_tokens,
        max_completion_tokens,
        document_reply=document_reply,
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
            content = f"{content}\n\n{docs_hint}"
        cost = _msg_tokens(content)
        if used + cost > budget:
            break
        out.append({"role": "system", "content": content})
        used += cost

    if docs and not out:
        hint = {"role": "system", "content": docs_hint}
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
            available = max(0, budget - used)
            keep = max(32, (available - 8) * 4)
            truncated = latest_user["content"][:keep] + "\n…[truncated]"
            if _msg_tokens(truncated) > available and available > 0:
                keep = max(1, (available - 8) * 4)
                truncated = latest_user["content"][:keep]
            if available <= 0:
                truncated = latest_user["content"][:1]
            latest_user = {"role": "user", "content": truncated}
            used = min(budget, used + _msg_tokens(latest_user["content"]))

    clarifying_dropped = 0
    if docs and earlier_turns:
        earlier_turns, clarifying_dropped = _drop_doc_clarifying_turns(earlier_turns)

    earlier_turns, pinned_draft, used, draft_pinned = _pin_latest_assistant_draft(
        earlier_turns,
        latest_user=latest_user,
        docs=docs,
        budget=budget,
        used=used,
    )

    docs_included = 0
    docs_truncated = 0
    doc_parts: list[str] = []
    packed_docs = list(docs)
    if packed_docs:
        # After a pinned draft, remaining budget still prefers retrieved chunks.
        doc_parts, used, docs_included, docs_truncated = _pack_doc_parts(
            packed_docs, budget=budget, used=used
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
    if pinned_draft is not None and draft_pinned:
        final_messages.append(pinned_draft)
    if latest_user is not None:
        user_content = latest_user["content"]
        if doc_parts:
            reminders = [DOC_USER_REMINDER]
            if rewrite_reply:
                reminders.append(REWRITE_USER_REMINDER)
            elif is_analysis_request(latest_query):
                reminders.append(ANALYSIS_USER_REMINDER)
            user_content = (
                DOCS_HEADER
                + "\n\n".join(doc_parts)
                + "\n\n"
                + "\n".join(reminders)
                + "\n\n"
                + user_content
            )
            if is_analysis_request(latest_query) and not rewrite_reply:
                user_content = f"{user_content.rstrip()}\n\n{ANALYSIS_FORMAT_LINE}"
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
        "draft_pinned": draft_pinned,
    }
    return ContextPack(messages=final_messages, explain=explain)
