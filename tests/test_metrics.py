from __future__ import annotations

import json
from pathlib import Path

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
