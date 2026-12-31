from __future__ import annotations

import json
from pathlib import Path

import pytest

from switchboard.metrics import summarize_audit


def test_scope_matches_api_bucket_keys(tmp_path: Path) -> None:
    audit = tmp_path / "audit"
    audit.mkdir()
    path = audit / "audit-20261220.jsonl"
    rows = [
        {
            "event": "route",
            "success": True,
            "route": "ollama",
            "token_fp": "abc123",
            "latency_ms": 10,
        },
        {
            "event": "route",
            "success": True,
            "route": "cloud",
            "user_id": "u-ada",
            "username": "ada",
            "latency_ms": 20,
        },
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    host = summarize_audit(audit)
    assert host["requests"] == 2
    api_key = next(row["user_id"] for row in host["by_user"] if row["username"] == "api")
    scoped = summarize_audit(audit, user_id=api_key)
    assert scoped["requests"] == 1
    assert scoped["scope"] == api_key
    member = summarize_audit(audit, user_id="u-ada")
    assert member["requests"] == 1
    assert host["local_latency_p50_ms"] == 10
    assert host["cloud_latency_p50_ms"] == 20
    assert host["local_prompt_tokens"] == 0
    assert host["auto_local"] == 0


def test_decision_score_and_split_metrics(tmp_path: Path) -> None:
    audit = tmp_path / "audit"
    audit.mkdir()
    path = audit / "audit-20261224.jsonl"
    rows = [
        {
            "event": "route_stream",
            "success": True,
            "route": "ollama",
            "requested_route": "auto",
            "score": 0,
            "threshold": 4,
            "reasons": [],
            "fallback": False,
            "latency_ms": 100,
            "prompt_tokens": 10,
            "completion_tokens": 5,
            "user_id": "u-ada",
            "username": "ada",
        },
        {
            "event": "route",
            "success": True,
            "route": "cloud",
            "requested_route": "auto",
            "score": 8,
            "threshold": 4,
            "reasons": ["code_fence", "cues"],
            "fallback": False,
            "latency_ms": 40,
            "prompt_tokens": 20,
            "completion_tokens": 8,
            "user_id": "u-ada",
            "username": "ada",
        },
        {
            "event": "route_stream",
            "success": True,
            "route": "cloud",
            "requested_route": "cloud",
            "force_cloud": True,
            "score": 0,
            "threshold": 4,
            "reasons": ["forced"],
            "latency_ms": 30,
            "prompt_tokens": 12,
            "completion_tokens": 6,
            "user_id": "u-bob",
            "username": "bob",
        },
        {
            "event": "route_stream",
            "success": True,
            "route": "cloud",
            "requested_route": "auto",
            "score": 0,
            "threshold": 4,
            "reasons": [],
            "fallback": True,
            "fallback_reason": "ttft_timeout",
            "latency_ms": 50,
            "prompt_tokens": 8,
            "completion_tokens": 4,
            "user_id": "u-bob",
            "username": "bob",
        },
        {
            "event": "route",
            "success": True,
            "route": "cloud",
            "requested_route": "auto",
            "score": 2,
            "threshold": 4,
            "reasons": ["history"],
            "fallback": True,
            "fallback_reason": "error",
            "escalation_skipped": None,
            "latency_ms": 60,
            "user_id": "u-bob",
            "username": "bob",
        },
        {
            "event": "route",
            "success": True,
            "route": "ollama",
            "latency_ms": 15,
            "prompt_tokens": 3,
            "completion_tokens": 1,
        },
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    host = summarize_audit(audit)
    assert host["requests"] == 6
    assert host["auto_local"] == 1
    assert host["auto_cloud"] == 1
    assert host["forced_cloud"] == 1
    assert host["force_cloud"] == 1
    assert host["fallback_ttft"] == 1
    assert host["fallback_error"] == 1
    assert host["auto_score_under"] == 3
    assert host["auto_score_hit"] == 1
    assert host["auto_no_signals"] == 2
    assert host["by_reason"]["no_signals"] == 2
    assert host["by_reason"]["code_fence"] == 1
    assert host["by_reason"]["cues"] == 1
    assert host["by_reason"]["history"] == 1
    assert host["local_prompt_tokens"] == 13
    assert host["local_completion_tokens"] == 6
    assert host["cloud_prompt_tokens"] == 40
    assert host["cloud_completion_tokens"] == 18
    assert host["local_latency_p50_ms"] is not None
    assert host["cloud_latency_p50_ms"] is not None
    assert host["local_latency_p95_ms"] is not None
    assert host["cloud_latency_p95_ms"] is not None

    member = summarize_audit(audit, user_id="u-ada")
    assert member["requests"] == 2
    assert member["auto_local"] == 1
    assert member["auto_cloud"] == 1
    assert member["force_cloud"] == 0
    assert member["by_user"] == []


def test_estimated_cost_from_split_tokens(tmp_path: Path) -> None:
    audit = tmp_path / "audit"
    audit.mkdir()
    path = audit / "audit-20261224.jsonl"
    rows = [
        {
            "event": "route",
            "success": True,
            "route": "ollama",
            "prompt_tokens": 1_000_000,
            "completion_tokens": 1_000_000,
            "user_id": "u-ada",
            "username": "ada",
        },
        {
            "event": "route",
            "success": True,
            "route": "cloud",
            "prompt_tokens": 1_000_000,
            "completion_tokens": 1_000_000,
            "user_id": "u-ada",
            "username": "ada",
        },
        {
            "event": "route",
            "success": True,
            "route": "cloud",
            "prompt_tokens": 500_000,
            "completion_tokens": 0,
            "user_id": "u-bob",
            "username": "bob",
        },
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    host = summarize_audit(
        audit,
        cloud_input_per_million=0.30,
        cloud_output_per_million=2.50,
        local_input_per_million=0.0,
        local_output_per_million=0.0,
        pricing_currency="USD",
    )
    assert host["local_billed_usd"] == 0.0
    assert host["cloud_billed_usd"] == pytest.approx(0.30 + 2.50 + 0.15)
    assert host["kept_local_usd"] == pytest.approx(0.30 + 2.50)
    assert host["pricing_currency"] == "USD"
    assert host["cloud_input_per_million"] == 0.30
    assert host["cloud_output_per_million"] == 2.50
    assert host["cost_estimated"] is True

    member = summarize_audit(
        audit,
        user_id="u-ada",
        cloud_input_per_million=0.30,
        cloud_output_per_million=2.50,
    )
    assert member["cloud_billed_usd"] == pytest.approx(0.30 + 2.50)
    assert member["kept_local_usd"] == pytest.approx(0.30 + 2.50)
    assert member["local_billed_usd"] == 0.0


def test_local_cloud_counts_match_route_split(tmp_path: Path) -> None:
    audit = tmp_path / "audit"
    audit.mkdir()
    path = audit / "audit-20261224.jsonl"
    rows = [
        {"event": "route", "success": True, "route": "ollama"},
        {"event": "route", "success": True, "route": "unsloth"},
        {"event": "route", "success": True, "route": "cloud"},
        {"event": "route_stream", "success": False, "route": "auto"},
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    host = summarize_audit(audit)
    assert host["requests"] == 4
    assert host["local"] == 2
    assert host["cloud"] == 1
    assert host["other"] == 1
    assert host["local"] + host["cloud"] + host["other"] == host["requests"]
    assert host["local_pct"] == pytest.approx(50.0)
    assert host["cloud_pct"] == pytest.approx(25.0)
