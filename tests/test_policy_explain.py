from pathlib import Path

import pytest

from switchboard.config import load_config
from switchboard.policy import analyze_prompt, decide_route


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


@pytest.fixture
def config():
    return load_config(SWITCHBOARD_TOML)


def test_analyze_prompt_includes_reasons(config) -> None:
    breakdown = analyze_prompt(
        "Please review this:\n```python\nprint(1)\n```",
        config,
    )
    assert breakdown.score >= config.cloud_score_threshold
    assert "code_fence" in breakdown.reasons


def test_decide_route_explain_payload(config) -> None:
    decision = decide_route(
        "Compare these two sorting methods and analyze tradeoffs.",
        config,
    )
    assert decision.chosen == "cloud"
    payload = decision.explain_dict()
    assert payload["chosen"] == "cloud"
    assert payload["score"] >= payload["threshold"]
    assert "cues" in payload["reasons"]


def test_attachments_and_profile_bias(config) -> None:
    prompt = (
        "Please review.\n\nAttached context:\n--- main.py ---\n"
        "```python\nprint(1)\n```"
    )
    plain = analyze_prompt(prompt, config, profile="chat")
    coded = analyze_prompt(prompt, config, profile="code")
    assert "attachments" in plain.reasons
    assert coded.score >= plain.score
    assert "profile" in coded.reasons


def test_large_attachment_auto_escalates_to_cloud(config) -> None:
    prompt = (
        "Please review.\n\nAttached context:\n--- notes.txt ---\n"
        + ("word " * 400)
    )
    assert len(prompt) > config.max_local_chars
    decision = decide_route(prompt, config, route="auto")
    assert decision.chosen == "cloud"
    assert "attachments" in decision.reasons
    assert decision.score >= decision.threshold


def test_forced_route_reason(config) -> None:
    decision = decide_route("What is 2+2?", config, route="cloud")
    assert decision.chosen == "cloud"
    assert decision.reasons == ("forced",)
