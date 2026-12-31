"""Server-side context assembly for route / route/stream."""

from __future__ import annotations

import uuid
from typing import Any, Protocol

import httpx

from switchboard.clients import ollama
from switchboard.config import ContextConfig, SwitchboardConfig
from switchboard.context.chunker import chunk_text
from switchboard.context.followup import (
    is_failed_document_stub,
    needs_document_grounding,
    retrieval_query_text,
    should_pin_latest_draft,
)
from switchboard.context.packer import ContextPack, DocumentSnippet, pack_context
from switchboard.context.retrieve import select_chunks, select_chunks_for_rewrite
from switchboard.context.summarize import refresh_summary
from switchboard.context.tokens import estimate_tokens
from switchboard.messages import last_user_text
from switchboard.result import ClientError


class DirectoryLike(Protocol):
    def get_thread(self, user_id: str, thread_id: str) -> Any: ...

    def list_attachments(self, user_id: str, thread_id: str) -> Any: ...

    def list_chunks_for_attachments(
        self,
        user_id: str,
        thread_id: str,
        attachment_ids: list[str] | None = None,
    ) -> Any: ...

    def list_messages(self, user_id: str, thread_id: str) -> Any: ...

    def update_thread_summary(
        self,
        user_id: str,
        thread_id: str,
        *,
        summary_text: str,
        summary_up_to_seq: int,
    ) -> Any: ...

    def replace_attachment_chunks(
        self,
        user_id: str,
        thread_id: str,
        attachment_id: str,
        chunks: list[dict[str, Any]],
    ) -> Any: ...


def budget_for_target(target: str, config: SwitchboardConfig) -> int:
    ctx = config.context
    if target == "cloud":
        return ctx.max_input_tokens_cloud
    # Keep local under both context config and unsloth/ollama windows.
    local_cap = ctx.max_input_tokens_local
    if target == "unsloth":
        local_cap = min(local_cap, int(config.unsloth_max_seq_length))
    return local_cap


def retrieve_k_for_target(target: str, config: SwitchboardConfig) -> int:
    if target == "cloud":
        return config.context.retrieve_k_cloud
    return config.context.retrieve_k_local


def _latest_assistant_text(messages: list[dict[str, str]]) -> str:
    for item in reversed(messages):
        if str(item.get("role") or "") == "assistant":
            content = str(item.get("content") or "").strip()
            if content and not is_failed_document_stub(content):
                return content
    return ""


def build_chunk_records(
    *,
    content: str,
    config: ContextConfig,
    embeddings: list[list[float]] | None = None,
) -> list[dict[str, Any]]:
    pieces = chunk_text(
        content,
        chunk_tokens=config.chunk_tokens,
        overlap_tokens=config.chunk_overlap_tokens,
    )
    records: list[dict[str, Any]] = []
    for index, piece in enumerate(pieces):
        embedding: list[float] = []
        if embeddings is not None and index < len(embeddings):
            embedding = list(embeddings[index])
        records.append(
            {
                "id": str(uuid.uuid4()),
                "chunk_index": piece.index,
                "text": piece.text,
                "token_estimate": piece.token_estimate,
                "embedding": embedding,
            }
        )
    return records


def embed_texts(
    client: httpx.Client,
    *,
    config: SwitchboardConfig,
    texts: list[str],
) -> list[list[float]]:
    if not texts:
        return []
    try:
        return ollama.embed(
            client,
            base_url=config.ollama_base_url,
            model=config.context.embed_model,
            texts=texts,
            timeout=float(config.status_timeout_s) + 30.0,
        )
    except ClientError:
        return [[] for _ in texts]


def prepare_document_chunks(
    client: httpx.Client,
    *,
    config: SwitchboardConfig,
    content: str,
) -> list[dict[str, Any]]:
    pieces = chunk_text(
        content,
        chunk_tokens=config.context.chunk_tokens,
        overlap_tokens=config.context.chunk_overlap_tokens,
    )
    embeddings = embed_texts(
        client, config=config, texts=[piece.text for piece in pieces]
    )
    return build_chunk_records(
        content=content, config=config.context, embeddings=embeddings
    )


def _strip_legacy_attachment_blocks(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    """Drop PoC inlined Attached context from history; docs come via retrieval."""
    out: list[dict[str, str]] = []
    marker = "Attached context:"
    for item in messages:
        role = str(item.get("role") or "")
        content = str(item.get("content") or "")
        if role == "user" and marker in content:
            head, _, _ = content.partition(marker)
            content = head.rstrip()
            if not content.strip():
                content = "Please review the attached files."
        out.append({"role": role, "content": content})
    return out


def _ensure_thread_chunks(
    directory: DirectoryLike,
    *,
    user_id: str,
    thread_id: str,
    config: SwitchboardConfig,
    http_client: httpx.Client,
) -> None:
    """Chunk/embed any attachment that has text but zero stored chunks."""
    rows = directory.list_attachments(user_id, thread_id) or []
    for row in rows:
        if int(getattr(row, "chunk_count", 0) or 0) > 0:
            continue
        text = str(getattr(row, "content_text", "") or "").strip()
        if not text:
            text = str(getattr(row, "excerpt", "") or "").strip()
        if not text:
            continue
        records = prepare_document_chunks(
            http_client, config=config, content=text
        )
        if records:
            directory.replace_attachment_chunks(
                user_id, thread_id, str(row.id), records
            )


def assemble_route_context(
    messages: list[dict[str, str]],
    *,
    target: str,
    config: SwitchboardConfig,
    http_client: httpx.Client,
    directory: DirectoryLike | None = None,
    user_id: str | None = None,
    thread_id: str | None = None,
    attachment_ids: list[str] | None = None,
    max_completion_tokens: int,
) -> ContextPack:
    """Pack history + summary + retrieved docs for a concrete route target.

    When attachment_ids is omitted, retrieves across all documents on the thread
    so follow-up turns still see previously uploaded files.
    """
    summary: str | None = None
    docs: list[DocumentSnippet] = []
    used_ids: list[str] = list(attachment_ids or [])
    can_retrieve = bool(directory is not None and user_id and thread_id)
    cleaned = (
        _strip_legacy_attachment_blocks(messages) if can_retrieve else list(messages)
    )

    if can_retrieve and directory is not None and user_id and thread_id:
        thread = directory.get_thread(user_id, thread_id)
        if thread is not None:
            summary = getattr(thread, "summary_text", None) or None
            _ensure_thread_chunks(
                directory,
                user_id=user_id,
                thread_id=thread_id,
                config=config,
                http_client=http_client,
            )
            # Explicit ids win; otherwise search the whole thread corpus.
            scope_ids = used_ids or None
            chunks = directory.list_chunks_for_attachments(
                user_id, thread_id, scope_ids
            )
            if chunks:
                if not used_ids:
                    used_ids = sorted(
                        {
                            str(getattr(c, "attachment_id", "") or "")
                            for c in chunks
                            if getattr(c, "attachment_id", None)
                        }
                    )
                query = last_user_text(cleaned)
                latest_draft = _latest_assistant_text(cleaned)
                pin_draft = should_pin_latest_draft(query)
                cover_source = needs_document_grounding(
                    query, has_attachments=bool(chunks)
                )
                embed_query = retrieval_query_text(
                    query, latest_draft if pin_draft else None
                )
                query_vecs = embed_texts(
                    http_client, config=config, texts=[embed_query]
                )
                query_vec = query_vecs[0] if query_vecs else []
                chunk_dicts = [
                    c.as_dict() if hasattr(c, "as_dict") else dict(c)
                    for c in chunks
                ]
                top_k = retrieve_k_for_target(target, config)
                if cover_source:
                    ranked = select_chunks_for_rewrite(
                        query_vec,
                        chunk_dicts,
                        top_k=max(top_k, len(chunk_dicts), 6),
                    )
                else:
                    ranked = select_chunks(
                        query_vec,
                        chunk_dicts,
                        top_k=top_k,
                    )
                for row in ranked:
                    docs.append(
                        DocumentSnippet(
                            attachment_id=row.attachment_id,
                            filename=row.filename,
                            text=row.text,
                            token_estimate=row.token_estimate
                            or estimate_tokens(row.text),
                        )
                    )

    packed = pack_context(
        cleaned,
        docs=docs,
        summary=summary,
        max_input_tokens=budget_for_target(target, config),
        max_completion_tokens=max_completion_tokens,
        recent_turns=config.context.recent_turns,
    )
    explain = dict(packed.explain)
    explain["target"] = target
    explain["attachment_ids"] = used_ids
    return ContextPack(messages=packed.messages, explain=explain)


def maybe_refresh_thread_summary(
    *,
    directory: DirectoryLike,
    user_id: str,
    thread_id: str,
    config: SwitchboardConfig,
    summarize: Any | None = None,
) -> dict[str, Any] | None:
    thread = directory.get_thread(user_id, thread_id)
    if thread is None:
        return None
    rows = directory.list_messages(user_id, thread_id) or []
    messages = [
        {
            "role": row.role,
            "content": row.content,
            "seq": index,
        }
        for index, row in enumerate(rows, start=1)
    ]
    result = refresh_summary(
        messages,
        prior_summary=getattr(thread, "summary_text", None) or None,
        summary_up_to_seq=int(getattr(thread, "summary_up_to_seq", 0) or 0),
        trigger_tokens=config.context.summary_trigger_tokens,
        summarize=summarize,
    )
    if result is None:
        return None
    text, seq = result
    updated = directory.update_thread_summary(
        user_id,
        thread_id,
        summary_text=text,
        summary_up_to_seq=seq,
    )
    if updated is None:
        return None
    return {
        "summary_text": text,
        "summary_up_to_seq": seq,
    }
