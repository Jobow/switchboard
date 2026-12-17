from pathlib import Path

import pytest

from switchboard.config import load_config
from switchboard.policy import PolicyError, choose_route, score_prompt


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


@pytest.fixture
def config():
    return load_config(SWITCHBOARD_TOML)


def test_easy_prompt_stays_on_local_backend(config) -> None:
    assert score_prompt("What is 2+2?", config) < config.cloud_score_threshold
    assert choose_route("What is 2+2?", config) == "ollama"


def test_scored_policy_escalates_hard_prompts(config) -> None:
    long_prompt = "a" * (config.max_local_chars + 1)
    assert config.local_first is False
    assert choose_route(long_prompt, config) == "cloud"
    assert choose_route("Please review this:\n```python\nprint(1)\n```", config) == "cloud"
    assert (
        choose_route("Compare these two sorting methods and analyze tradeoffs.", config)
        == "cloud"
    )


def test_local_first_keeps_hard_prompts_local(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    toml = tmp_path / "switchboard.toml"
    text = SWITCHBOARD_TOML.read_text(encoding="utf-8").replace(
        "local_first = false",
        "local_first = true",
        1,
    )
    toml.write_text(text, encoding="utf-8")
    config = load_config(toml)
    long_prompt = "a" * (config.max_local_chars + 1)
    assert choose_route(long_prompt, config) == "ollama"
    assert choose_route("Please review this:\n```python\nprint(1)\n```", config) == "ollama"


def test_history_weight_raises_score(config) -> None:
    prompt = "What is 2+2?"
    base = score_prompt(prompt, config, message_count=1)
    heavy = score_prompt(prompt, config, message_count=6)
    assert heavy >= base + config.history_weight


@pytest.mark.parametrize("forced", ["ollama", "unsloth", "cloud"])
def test_forced_route_is_honored(config, forced: str) -> None:
    hard_prompt = "Implement a parser step by step.\n```python\npass\n```"
    assert choose_route(hard_prompt, config, route=forced) == forced
    assert choose_route("What is 2+2?", config, route=forced) == forced


def test_auto_uses_configured_local_backend(tmp_path: Path) -> None:
    toml = tmp_path / "switchboard.toml"
    text = SWITCHBOARD_TOML.read_text(encoding="utf-8").replace(
        'local_backend = "ollama"',
        'local_backend = "unsloth"',
        1,
    )
    toml.write_text(text, encoding="utf-8")
    unsloth_config = load_config(toml)
    assert choose_route("What is 2+2?", unsloth_config) == "unsloth"


def test_unknown_forced_route_is_rejected(config) -> None:
    with pytest.raises(PolicyError, match="route"):
        choose_route("What is 2+2?", config, route="docker")
