"""Append-only JSONL audit log for team ops."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path

from switchboard.redact import redact_secrets

_AUDIT_LOCK = threading.Lock()


def append_audit(
    *,
    audit_dir: Path,
    event: str,
    token_fp: str = "",
    route: str = "",
    model: str = "",
    latency_ms: float | None = None,
    prompt_tokens: int | None = None,
    completion_tokens: int | None = None,
    success: bool = True,
    error: str = "",
    prompt: str | None = None,
    log_prompts: bool = False,
    secrets: tuple[str, ...] = (),
) -> Path:
    row: dict = {
        "logged_at": datetime.now(timezone.utc).isoformat(),
        "event": event,
        "token_fp": token_fp,
        "route": route,
        "model": model,
        "success": success,
    }
    if latency_ms is not None:
        row["latency_ms"] = latency_ms
    if prompt_tokens is not None:
        row["prompt_tokens"] = prompt_tokens
    if completion_tokens is not None:
        row["completion_tokens"] = completion_tokens
    if error:
        row["error"] = redact_secrets(error, *secrets)
    if log_prompts and prompt is not None:
        row["prompt"] = redact_secrets(prompt, *secrets)

    audit_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    path = audit_dir / f"audit-{stamp}.jsonl"
    line = json.dumps(row, ensure_ascii=False) + "\n"
    with _AUDIT_LOCK:
        with path.open("a", encoding="utf-8") as handle:
            handle.write(line)
    return path
