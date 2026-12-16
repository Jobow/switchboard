from pathlib import Path

import pytest

from hybridllm.config import load_config
from hybridllm.policy import PolicyError, choose_route


REPO_ROOT = Path(__file__).resolve().parents[1]
HYBRID_TOML = REPO_ROOT / "config" / "hybrid.toml"


@pytest.fixture
def config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    return load_config(HYBRID_TOML)


def test_easy_prompt_stays_on_local_backend(config) -> None:
    assert choose_route("What is 2+2?", config) == "ollama"


def test_local_first_keeps_hard_prompts_local(config) -> None:
    long_prompt = "a" * (config.max_local_chars + 1)
    assert config.local_first is True
    assert choose_route(long_prompt, config) == "ollama"
    assert choose_route("Please review this:\n```python\nprint(1)\n```", config) == "ollama"
    assert choose_route("Compare these two sorting methods.", config) == "ollama"


def test_without_local_first_escalates_hard_prompts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    toml = tmp_path / "hybrid.toml"
    text = HYBRID_TOML.read_text(encoding="utf-8").replace(
        "local_first = true",
        "local_first = false",
        1,
    )
    toml.write_text(text, encoding="utf-8")
    config = load_config(toml)
    long_prompt = "a" * (config.max_local_chars + 1)
    assert choose_route(long_prompt, config) == "cloud"
    assert choose_route("Please review this:\n```python\nprint(1)\n```", config) == "cloud"
    assert choose_route("Compare these two sorting methods.", config) == "cloud"


@pytest.mark.parametrize("forced", ["ollama", "unsloth", "cloud"])
def test_forced_route_is_honored(config, forced: str) -> None:
    hard_prompt = "Implement a parser step by step.\n```python\npass\n```"
    assert choose_route(hard_prompt, config, route=forced) == forced
    assert choose_route("What is 2+2?", config, route=forced) == forced


def test_auto_uses_configured_local_backend(config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    toml = tmp_path / "hybrid.toml"
    text = HYBRID_TOML.read_text(encoding="utf-8").replace(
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
