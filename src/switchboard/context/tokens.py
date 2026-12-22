"""Token estimates for context budgeting (no heavy tokenizer dependency)."""

from __future__ import annotations


def estimate_tokens(text: str) -> int:
    """Approximate tokens as ~4 characters each (English/code mix)."""
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)
