from pathlib import Path

from hybridllm.config import load_config
from hybridllm.eval_harness import load_cases, run_harness


REPO_ROOT = Path(__file__).resolve().parents[1]
HYBRID_TOML = REPO_ROOT / "config" / "hybrid.toml"
GOLDEN = REPO_ROOT / "evals" / "golden_routes.jsonl"


def test_golden_route_cases_pass() -> None:
    config = load_config(HYBRID_TOML)
    cases = load_cases(GOLDEN)
    summary = run_harness(cases, config)
    assert summary["failed"] == 0, summary
    assert summary["passed"] == summary["total"]
