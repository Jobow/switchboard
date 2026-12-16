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


def summarize_audit(audit_dir: Path | str, *, max_files: int = 14) -> dict[str, Any]:
    root = Path(audit_dir)
    if not root.is_dir():
        return {
            "requests": 0,
            "successes": 0,
            "errors": 0,
            "error_rate": 0.0,
            "local_pct": 0.0,
            "cloud_pct": 0.0,
            "latency_p50_ms": None,
            "latency_p95_ms": None,
            "by_route": {},
        }

    files = sorted(root.glob("audit-*.jsonl"), reverse=True)[:max_files]
    total = 0
    successes = 0
    errors = 0
    latencies: list[float] = []
    by_route: dict[str, int] = {}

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
                total += 1
                if row.get("success"):
                    successes += 1
                else:
                    errors += 1
                route = str(row.get("route") or "unknown")
                by_route[route] = by_route.get(route, 0) + 1
                latency = row.get("latency_ms")
                if isinstance(latency, (int, float)):
                    latencies.append(float(latency))

    latencies.sort()
    local_count = sum(
        count for route, count in by_route.items() if route in {"ollama", "unsloth"}
    )
    cloud_count = by_route.get("cloud", 0)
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
    }
