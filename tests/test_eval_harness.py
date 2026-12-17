from pathlib import Path

from switchboard.config import load_config
from switchboard.eval_harness import load_cases, run_harness


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"
GOLDEN = REPO_ROOT / "evals" / "golden_routes.jsonl"


def test_golden_route_cases_pass() -> None:
    config = load_config(SWITCHBOARD_TOML)
    cases = load_cases(GOLDEN)
    summary = run_harness(cases, config)
    assert summary["failed"] == 0, summary
    assert summary["passed"] == summary["total"]
