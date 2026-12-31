"""Append-only JSONL audit log for team ops."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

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
    user_id: str = "",
    username: str = "",
    requested_route: str = "",
    score: int | None = None,
    threshold: int | None = None,
    reasons: list[str] | tuple[str, ...] | None = None,
    fallback: bool | None = None,
    fallback_reason: str | None = None,
    force_cloud: bool | None = None,
    escalation_skipped: str | None = None,
) -> Path:
    row: dict = {
        "logged_at": datetime.now(timezone.utc).isoformat(),
        "event": event,
        "token_fp": token_fp,
        "route": route,
        "model": model,
        "success": success,
    }
    if user_id:
        row["user_id"] = user_id
    if username:
        row["username"] = username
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
    if requested_route:
        row["requested_route"] = requested_route
    if score is not None:
        row["score"] = int(score)
    if threshold is not None:
        row["threshold"] = int(threshold)
    if reasons is not None:
        row["reasons"] = [str(item) for item in reasons]
    if fallback is not None:
        row["fallback"] = bool(fallback)
    if fallback_reason:
        row["fallback_reason"] = fallback_reason
    if force_cloud is not None:
        row["force_cloud"] = bool(force_cloud)
    if escalation_skipped:
        row["escalation_skipped"] = escalation_skipped

    audit_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    path = audit_dir / f"audit-{stamp}.jsonl"
    line = json.dumps(row, ensure_ascii=False) + "\n"
    with _AUDIT_LOCK:
        with path.open("a", encoding="utf-8") as handle:
            handle.write(line)
    return path


def read_audit(
    audit_dir: Path | str,
    *,
    limit: int = 100,
    event: str | None = None,
    user_id: str | None = None,
    log_prompts: bool = False,
    max_files: int = 14,
) -> list[dict[str, Any]]:
    root = Path(audit_dir)
    cap = max(1, min(int(limit), 200))
    if not root.is_dir():
        return []
    files = sorted(root.glob("audit-*.jsonl"), reverse=True)[:max_files]
    rows: list[dict[str, Any]] = []
    for path in files:
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    raw = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(raw, dict):
                    continue
                if event and str(raw.get("event") or "") != event:
                    continue
                if user_id and str(raw.get("user_id") or "") != user_id:
                    continue
                item = dict(raw)
                if not log_prompts:
                    item.pop("prompt", None)
                rows.append(item)
    rows.sort(key=lambda row: str(row.get("logged_at") or ""), reverse=True)
    return rows[:cap]
