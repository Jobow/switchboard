from pathlib import Path

from switchboard.config import load_config
from switchboard.eval_harness import load_cases, run_harness


REPO_ROOT = Path(__file__).resolve().parents[1]


def test_golden_routes_all_pass() -> None:
    config = load_config(REPO_ROOT / "config" / "switchboard.toml")
    cases = load_cases(REPO_ROOT / "evals" / "golden_routes.jsonl")
    assert len(cases) >= 30
    summary = run_harness(cases, config)
    failed = [row for row in summary["results"] if not row["ok"]]
    assert failed == [], failed
