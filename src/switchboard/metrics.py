"""Aggregate usage metrics from audit JSONL files."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def _percentile(sorted_values: list[float], pct: float) -> float | None:
    if not sorted_values:
        return None
    if len(sorted_values) == 1:
        return sorted_values[0]
    rank = (len(sorted_values) - 1) * pct
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return sorted_values[low]
    weight = rank - low
    return sorted_values[low] * (1 - weight) + sorted_values[high] * weight


def _empty_bucket() -> dict[str, Any]:
    return {
        "requests": 0,
        "successes": 0,
        "errors": 0,
        "local": 0,
        "cloud": 0,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "latencies": [],
    }


def _finalize_bucket(bucket: dict[str, Any]) -> dict[str, Any]:
    latencies = sorted(bucket["latencies"])
    total = int(bucket["requests"])
    errors = int(bucket["errors"])
    return {
        "requests": total,
        "successes": int(bucket["successes"]),
        "errors": errors,
        "error_rate": (errors / total) if total else 0.0,
        "local": int(bucket["local"]),
        "cloud": int(bucket["cloud"]),
        "prompt_tokens": int(bucket["prompt_tokens"]),
        "completion_tokens": int(bucket["completion_tokens"]),
        "latency_p50_ms": _percentile(latencies, 0.50),
    }


def _row_user_key(row: dict[str, Any]) -> tuple[str, str]:
    user_id = str(row.get("user_id") or "").strip()
    username = str(row.get("username") or "").strip()
    if user_id:
        return user_id, username or user_id
    if username:
        return f"name:{username}", username
    token_fp = str(row.get("token_fp") or "").strip()
    if token_fp:
        return f"api:{token_fp}", "api"
    return "unknown", "unknown"


def summarize_audit(
    audit_dir: Path | str,
    *,
    max_files: int = 14,
    user_id: str | None = None,
) -> dict[str, Any]:
    root = Path(audit_dir)
    empty = {
        "requests": 0,
        "successes": 0,
        "errors": 0,
        "error_rate": 0.0,
        "local_pct": 0.0,
        "cloud_pct": 0.0,
        "latency_p50_ms": None,
        "latency_p95_ms": None,
        "by_route": {},
        "by_user": [],
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "scope": user_id or "host",
    }
    if not root.is_dir():
        return empty

    files = sorted(root.glob("audit-*.jsonl"), reverse=True)[:max_files]
    total = 0
    successes = 0
    errors = 0
    latencies: list[float] = []
    by_route: dict[str, int] = {}
    by_user: dict[str, dict[str, Any]] = {}
    prompt_tokens = 0
    completion_tokens = 0
    scope_user = (user_id or "").strip() or None

    for path in files:
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(row, dict):
                    continue
                if row.get("event") not in {"route", "route_stream"}:
                    continue
                row_user = str(row.get("user_id") or "").strip()
                bucket_key, _ = _row_user_key(row)
                if scope_user and row_user != scope_user and bucket_key != scope_user:
                    continue
                total += 1
                ok = bool(row.get("success"))
                if ok:
                    successes += 1
                else:
                    errors += 1
                route = str(row.get("route") or "unknown")
                by_route[route] = by_route.get(route, 0) + 1
                latency = row.get("latency_ms")
                if isinstance(latency, (int, float)):
                    latencies.append(float(latency))
                p_tok = row.get("prompt_tokens")
                c_tok = row.get("completion_tokens")
                if isinstance(p_tok, int):
                    prompt_tokens += p_tok
                if isinstance(c_tok, int):
                    completion_tokens += c_tok

                key, label = _row_user_key(row)
                bucket = by_user.setdefault(
                    key,
                    {**_empty_bucket(), "user_id": row_user or key, "username": label},
                )
                bucket["requests"] += 1
                if ok:
                    bucket["successes"] += 1
                else:
                    bucket["errors"] += 1
                if route in {"ollama", "unsloth"}:
                    bucket["local"] += 1
                elif route == "cloud":
                    bucket["cloud"] += 1
                if isinstance(p_tok, int):
                    bucket["prompt_tokens"] += p_tok
                if isinstance(c_tok, int):
                    bucket["completion_tokens"] += c_tok
                if isinstance(latency, (int, float)):
                    bucket["latencies"].append(float(latency))

    latencies.sort()
    local_count = sum(
        count for route, count in by_route.items() if route in {"ollama", "unsloth"}
    )
    cloud_count = by_route.get("cloud", 0)
    user_rows = []
    for bucket in by_user.values():
        finalized = _finalize_bucket(bucket)
        user_rows.append(
            {
                "user_id": bucket["user_id"],
                "username": bucket["username"],
                **finalized,
            }
        )
    user_rows.sort(key=lambda item: (-int(item["requests"]), str(item["username"])))
    return {
        "requests": total,
        "successes": successes,
        "errors": errors,
        "error_rate": (errors / total) if total else 0.0,
        "local_pct": (local_count / total * 100.0) if total else 0.0,
        "cloud_pct": (cloud_count / total * 100.0) if total else 0.0,
        "latency_p50_ms": _percentile(latencies, 0.50),
        "latency_p95_ms": _percentile(latencies, 0.95),
        "by_route": by_route,
        "by_user": [] if scope_user else user_rows,
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "scope": scope_user or "host",
    }
