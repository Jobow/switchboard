from pathlib import Path

import pytest

from switchboard.config import ConfigError, load_config


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def test_load_committed_config_defaults_to_ollama() -> None:
    config = load_config(SWITCHBOARD_TOML)
    assert config.local_backend == "ollama"
    assert config.ollama_base_url == "http://127.0.0.1:11434"
    assert config.ollama_model == "qwen2.5:1.5b-hybrid"
    assert config.unsloth_base_url == "http://127.0.0.1:8008"
    assert config.unsloth_hf_model == "unsloth/Qwen2.5-3B-Instruct"
    assert config.unsloth_load_in_4bit is True
    assert config.unsloth_max_seq_length == 1024
    assert config.cloud_base_url == "https://generativelanguage.googleapis.com/v1beta/openai/"
    assert config.cloud_model == "gemini-3.5-flash-lite"
    assert "Switchboard" in config.profiles["chat"].system_prompt
    assert config.cloud_api_key == ""
    assert config.cloud_configured is False
    assert config.local_first is False
    assert config.max_completion_tokens == 128
    assert config.auth_enabled is True
    assert config.api_tokens == ("test-token-alpha", "test-token-beta")
    assert config.router_host == "0.0.0.0"
    assert config.cloud_score_threshold == 4
    assert "chat" in config.profiles
    assert config.profiles["chat"].max_completion_tokens == 128
    assert config.profiles["code"].max_completion_tokens == 256
    assert config.ollama_timeout_s == 180
    assert config.cloud_timeout_s == 45
    assert config.status_timeout_s == 8
    assert config.route_deadline_s == 240
    assert config.local_ttft_s == 35
    assert config.context.max_input_tokens_local == 2048
    assert config.context.retrieve_k_cloud == 8
    assert config.context.embed_model == "nomic-embed-text"


def test_cloud_key_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    assert config.cloud_api_key == "test-key"
    assert config.cloud_configured is True


def test_auth_enabled_requires_tokens(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_API_TOKENS", "")
    with pytest.raises(ConfigError, match="SWITCHBOARD_API_TOKENS"):
        load_config(SWITCHBOARD_TOML)


def test_unknown_backend_is_rejected(tmp_path: Path) -> None:
    bad = tmp_path / "switchboard.toml"
    text = SWITCHBOARD_TOML.read_text(encoding="utf-8").replace(
        'local_backend = "ollama"',
        'local_backend = "docker"',
        1,
    )
    bad.write_text(text, encoding="utf-8")
    with pytest.raises(ConfigError, match="local_backend"):
        load_config(bad)


def test_missing_config_file_is_rejected(tmp_path: Path) -> None:
    missing = tmp_path / "missing.toml"
    with pytest.raises(ConfigError, match="not found"):
        load_config(missing)
