"""Local-first vector ranking over document chunks."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence


@dataclass(frozen=True)
class RankedChunk:
    chunk_id: str
    attachment_id: str
    filename: str
    text: str
    token_estimate: int
    score: float


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for left, right in zip(a, b):
        dot += left * right
        norm_a += left * left
        norm_b += right * right
    if norm_a <= 0.0 or norm_b <= 0.0:
        return 0.0
    return dot / (math.sqrt(norm_a) * math.sqrt(norm_b))


def rank_chunks(
    query_embedding: Sequence[float],
    chunks: Sequence[dict],
    *,
    top_k: int,
) -> list[RankedChunk]:
    """Rank chunk dicts that include embedding/text/token_estimate/ids.

    When embeddings are missing, preserves original order (first-k fallback).
    """
    if top_k < 1 or not chunks:
        return []
    rescored: list[tuple[float, int, RankedChunk]] = []
    for idx, item in enumerate(chunks):
        embedding = item.get("embedding") or []
        if not isinstance(embedding, (list, tuple)):
            embedding = []
        score = (
            cosine_similarity(query_embedding, embedding)
            if query_embedding and embedding
            else 0.0
        )
        row = RankedChunk(
            chunk_id=str(item.get("id") or ""),
            attachment_id=str(item.get("attachment_id") or ""),
            filename=str(item.get("filename") or "file"),
            text=str(item.get("text") or ""),
            token_estimate=int(item.get("token_estimate") or 0),
            score=float(score),
        )
        rescored.append((score, idx, row))
    rescored.sort(key=lambda t: (-t[0], t[1]))
    return [row for _, _, row in rescored[:top_k]]


def select_chunks(
    query_embedding: Sequence[float],
    chunks: Sequence[dict],
    *,
    top_k: int,
) -> list[RankedChunk]:
    """Rank chunks and keep at least one hit from each attachment when possible.

    Follow-up questions such as role gaps otherwise fill top-k with the longer
    CV and drop the shorter job description.
    """
    ranked = rank_chunks(query_embedding, chunks, top_k=max(len(chunks), top_k, 1))
    if top_k < 1 or not ranked:
        return []
    attachment_ids = []
    seen_attachments: set[str] = set()
    for row in ranked:
        if row.attachment_id and row.attachment_id not in seen_attachments:
            seen_attachments.add(row.attachment_id)
            attachment_ids.append(row.attachment_id)
    if len(attachment_ids) <= 1 or top_k == 1:
        return ranked[:top_k]

    chosen: list[RankedChunk] = []
    chosen_ids: set[str] = set()
    covered: set[str] = set()
    for row in ranked:
        if row.attachment_id in covered:
            continue
        chosen.append(row)
        chosen_ids.add(row.chunk_id)
        covered.add(row.attachment_id)
        if len(chosen) >= top_k:
            return chosen
    for row in ranked:
        if row.chunk_id in chosen_ids:
            continue
        chosen.append(row)
        chosen_ids.add(row.chunk_id)
        if len(chosen) >= top_k:
            break
    return chosen
