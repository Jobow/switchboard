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


def test_long_prompt_goes_to_cloud(config) -> None:
    prompt = "a" * (config.max_local_chars + 1)
    assert choose_route(prompt, config) == "cloud"


def test_code_fence_goes_to_cloud(config) -> None:
    prompt = "Please review this:\n```python\nprint(1)\n```"
    assert choose_route(prompt, config) == "cloud"


def test_reasoning_cue_goes_to_cloud(config) -> None:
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
