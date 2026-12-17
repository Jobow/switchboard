"""Append one JSON object per routed prompt under data/runs."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path

from switchboard.redact import redact_secrets
from switchboard.result import RouteResult

_RUN_LOCK = threading.Lock()


def append_run(
    result: RouteResult,
    *,
    runs_dir: Path,
    prompt: str,
    secrets: tuple[str, ...] = (),
) -> Path:
    return _append_row(
        {
            **result.as_dict(),
            "prompt": prompt,
            "logged_at": datetime.now(timezone.utc).isoformat(),
        },
        runs_dir=runs_dir,
        secrets=secrets,
    )


def append_failure(
    *,
    runs_dir: Path,
    prompt: str,
    route: str,
    error: str,
    fallback: bool,
    failed_side: str | None,
    secrets: tuple[str, ...] = (),
) -> Path:
    return _append_row(
        {
            "response": "",
            "route": route,
            "error": error,
            "fallback": fallback,
            "failed_side": failed_side,
            "prompt": prompt,
            "logged_at": datetime.now(timezone.utc).isoformat(),
        },
        runs_dir=runs_dir,
        secrets=secrets,
    )


def _redact_row(row: dict, secrets: tuple[str, ...]) -> dict:
    cleaned: dict = {}
    for key, value in row.items():
        cleaned[key] = redact_secrets(value, *secrets) if isinstance(value, str) else value
    return cleaned


def _append_row(row: dict, *, runs_dir: Path, secrets: tuple[str, ...] = ()) -> Path:
    row = _redact_row(row, secrets)
    runs_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    path = runs_dir / f"runs-{stamp}.jsonl"
    line = json.dumps(row, ensure_ascii=False) + "\n"
    with _RUN_LOCK:
        with path.open("a", encoding="utf-8") as handle:
            handle.write(line)
    return path
