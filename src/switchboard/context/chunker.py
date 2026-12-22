"""Split document text into overlapping chunks for retrieval."""

from __future__ import annotations

from dataclasses import dataclass

from switchboard.context.tokens import estimate_tokens


@dataclass(frozen=True)
class TextChunk:
    index: int
    text: str
    token_estimate: int


def chunk_text(
    text: str,
    *,
    chunk_tokens: int = 400,
    overlap_tokens: int = 40,
) -> list[TextChunk]:
    """Chunk by approximate token windows with character-level overlap."""
    clean = (text or "").strip()
    if not clean:
        return []
    chunk_tokens = max(32, int(chunk_tokens))
    overlap_tokens = max(0, min(int(overlap_tokens), chunk_tokens // 2))
    # Convert token budgets to character windows (~4 chars/token).
    window = chunk_tokens * 4
    overlap = overlap_tokens * 4
    step = max(1, window - overlap)

    chunks: list[TextChunk] = []
    start = 0
    index = 0
    length = len(clean)
    while start < length:
        end = min(length, start + window)
        # Prefer breaking on whitespace near the window end.
        if end < length:
            break_at = clean.rfind(" ", start + window // 2, end)
            if break_at > start:
                end = break_at
        piece = clean[start:end].strip()
        if piece:
            chunks.append(
                TextChunk(
                    index=index,
                    text=piece,
                    token_estimate=estimate_tokens(piece),
                )
            )
            index += 1
        if end >= length:
            break
        start = max(end - overlap, start + 1)
    return chunks
