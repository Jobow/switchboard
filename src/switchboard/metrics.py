"""Aggregate usage metrics from audit JSONL files."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

LOCAL_ROUTES = frozenset({"ollama", "unsloth"})
AUTO_REASONS = (
    "length",
    "cues",
    "code_fence",
    "attachments",
    "history",
    "profile",
    "no_signals",
)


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


def _empty_metrics(scope: str) -> dict[str, Any]:
    return {
        "requests": 0,
        "successes": 0,
        "errors": 0,
        "error_rate": 0.0,
        "local": 0,
        "cloud": 0,
        "other": 0,
        "local_pct": 0.0,
        "cloud_pct": 0.0,
        "latency_p50_ms": None,
        "latency_p95_ms": None,
        "local_latency_p50_ms": None,
        "local_latency_p95_ms": None,
        "cloud_latency_p50_ms": None,
        "cloud_latency_p95_ms": None,
        "by_route": {},
        "by_user": [],
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "local_prompt_tokens": 0,
        "local_completion_tokens": 0,
        "cloud_prompt_tokens": 0,
        "cloud_completion_tokens": 0,
        "auto_local": 0,
        "auto_cloud": 0,
        "forced_cloud": 0,
        "force_cloud": 0,
        "fallback_error": 0,
        "fallback_ttft": 0,
        "cloud_skipped": 0,
        "auto_score_under": 0,
        "auto_score_hit": 0,
        "auto_no_signals": 0,
        "by_reason": {key: 0 for key in AUTO_REASONS},
        "scope": scope,
        "pricing_currency": "USD",
        "cloud_input_per_million": 0.30,
        "cloud_output_per_million": 2.50,
        "local_input_per_million": 0.0,
        "local_output_per_million": 0.0,
        "local_billed_usd": 0.0,
        "cloud_billed_usd": 0.0,
        "kept_local_usd": 0.0,
        "cost_estimated": True,
    }


def _token_cost_usd(
    prompt_tokens: int,
    completion_tokens: int,
    input_per_million: float,
    output_per_million: float,
) -> float:
    return round(
        (prompt_tokens * input_per_million + completion_tokens * output_per_million)
        / 1_000_000.0,
        10,
    )


def _reason_list(row: dict[str, Any]) -> list[str]:
    raw = row.get("reasons")
    if not isinstance(raw, list):
        return []
    return [str(item) for item in raw if str(item).strip()]


def summarize_audit(
    audit_dir: Path | str,
    *,
    max_files: int = 14,
    user_id: str | None = None,
    pricing_currency: str = "USD",
    cloud_input_per_million: float = 0.30,
    cloud_output_per_million: float = 2.50,
    local_input_per_million: float = 0.0,
    local_output_per_million: float = 0.0,
) -> dict[str, Any]:
    scope_user = (user_id or "").strip() or None
    empty = _empty_metrics(scope_user or "host")
    empty.update(
        {
            "pricing_currency": pricing_currency,
            "cloud_input_per_million": cloud_input_per_million,
            "cloud_output_per_million": cloud_output_per_million,
            "local_input_per_million": local_input_per_million,
            "local_output_per_million": local_output_per_million,
        }
    )
    root = Path(audit_dir)
    if not root.is_dir():
        return empty

    files = sorted(root.glob("audit-*.jsonl"), reverse=True)[:max_files]
    total = 0
    successes = 0
    errors = 0
    latencies: list[float] = []
    local_latencies: list[float] = []
    cloud_latencies: list[float] = []
    by_route: dict[str, int] = {}
    by_user: dict[str, dict[str, Any]] = {}
    prompt_tokens = 0
    completion_tokens = 0
    local_prompt_tokens = 0
    local_completion_tokens = 0
    cloud_prompt_tokens = 0
    cloud_completion_tokens = 0
    auto_local = 0
    auto_cloud = 0
    forced_cloud = 0
    force_cloud = 0
    fallback_error = 0
    fallback_ttft = 0
    cloud_skipped = 0
    auto_score_under = 0
    auto_score_hit = 0
    auto_no_signals = 0
    by_reason = {key: 0 for key in AUTO_REASONS}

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
                    if route in LOCAL_ROUTES:
                        local_latencies.append(float(latency))
                    elif route == "cloud":
                        cloud_latencies.append(float(latency))
                p_tok = row.get("prompt_tokens")
                c_tok = row.get("completion_tokens")
                if isinstance(p_tok, int):
                    prompt_tokens += p_tok
                    if route in LOCAL_ROUTES:
                        local_prompt_tokens += p_tok
                    elif route == "cloud":
                        cloud_prompt_tokens += p_tok
                if isinstance(c_tok, int):
                    completion_tokens += c_tok
                    if route in LOCAL_ROUTES:
                        local_completion_tokens += c_tok
                    elif route == "cloud":
                        cloud_completion_tokens += c_tok

                requested = str(row.get("requested_route") or "").strip()
                fallback = bool(row.get("fallback"))
                fallback_reason = str(row.get("fallback_reason") or "").strip()
                if requested == "auto" and route in LOCAL_ROUTES and not fallback:
                    auto_local += 1
                if requested == "auto" and route == "cloud" and not fallback:
                    auto_cloud += 1
                if requested == "cloud":
                    forced_cloud += 1
                if row.get("force_cloud") is True:
                    force_cloud += 1
                if fallback and fallback_reason == "ttft_timeout":
                    fallback_ttft += 1
                elif fallback:
                    fallback_error += 1
                if row.get("escalation_skipped"):
                    cloud_skipped += 1

                score = row.get("score")
                threshold = row.get("threshold")
                reasons = _reason_list(row)
                if requested == "auto" and isinstance(score, int):
                    bar = threshold if isinstance(threshold, int) else 4
                    if score < bar:
                        auto_score_under += 1
                    else:
                        auto_score_hit += 1
                    if score == 0 and not reasons:
                        auto_no_signals += 1
                    if not reasons:
                        by_reason["no_signals"] += 1
                    else:
                        for reason in reasons:
                            if reason in by_reason:
                                by_reason[reason] += 1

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
                if route in LOCAL_ROUTES:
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
    local_latencies.sort()
    cloud_latencies.sort()
    local_count = sum(
        count for route, count in by_route.items() if route in LOCAL_ROUTES
    )
    cloud_count = by_route.get("cloud", 0)
    other_count = max(0, total - local_count - cloud_count)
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
    payload = _empty_metrics(scope_user or "host")
    payload.update(
        {
            "requests": total,
            "successes": successes,
            "errors": errors,
            "error_rate": (errors / total) if total else 0.0,
            "local": local_count,
            "cloud": cloud_count,
            "other": other_count,
            "local_pct": (local_count / total * 100.0) if total else 0.0,
            "cloud_pct": (cloud_count / total * 100.0) if total else 0.0,
            "latency_p50_ms": _percentile(latencies, 0.50),
            "latency_p95_ms": _percentile(latencies, 0.95),
            "local_latency_p50_ms": _percentile(local_latencies, 0.50),
            "local_latency_p95_ms": _percentile(local_latencies, 0.95),
            "cloud_latency_p50_ms": _percentile(cloud_latencies, 0.50),
            "cloud_latency_p95_ms": _percentile(cloud_latencies, 0.95),
            "by_route": by_route,
            "by_user": [] if scope_user else user_rows,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "local_prompt_tokens": local_prompt_tokens,
            "local_completion_tokens": local_completion_tokens,
            "cloud_prompt_tokens": cloud_prompt_tokens,
            "cloud_completion_tokens": cloud_completion_tokens,
            "auto_local": auto_local,
            "auto_cloud": auto_cloud,
            "forced_cloud": forced_cloud,
            "force_cloud": force_cloud,
            "fallback_error": fallback_error,
            "fallback_ttft": fallback_ttft,
            "cloud_skipped": cloud_skipped,
            "auto_score_under": auto_score_under,
            "auto_score_hit": auto_score_hit,
            "auto_no_signals": auto_no_signals,
            "by_reason": by_reason,
            "pricing_currency": pricing_currency,
            "cloud_input_per_million": cloud_input_per_million,
            "cloud_output_per_million": cloud_output_per_million,
            "local_input_per_million": local_input_per_million,
            "local_output_per_million": local_output_per_million,
            "local_billed_usd": _token_cost_usd(
                local_prompt_tokens,
                local_completion_tokens,
                local_input_per_million,
                local_output_per_million,
            ),
            "cloud_billed_usd": _token_cost_usd(
                cloud_prompt_tokens,
                cloud_completion_tokens,
                cloud_input_per_million,
                cloud_output_per_million,
            ),
            "kept_local_usd": _token_cost_usd(
                local_prompt_tokens,
                local_completion_tokens,
                cloud_input_per_million,
                cloud_output_per_million,
            ),
            "cost_estimated": True,
        }
    )
    return payload
