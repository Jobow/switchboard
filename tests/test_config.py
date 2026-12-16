from pathlib import Path

import pytest

from hybridllm.config import ConfigError, load_config


REPO_ROOT = Path(__file__).resolve().parents[1]
HYBRID_TOML = REPO_ROOT / "config" / "hybrid.toml"


def test_load_committed_config_defaults_to_ollama(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    config = load_config(HYBRID_TOML)
    assert config.local_backend == "ollama"
    assert config.ollama_base_url == "http://127.0.0.1:11434"
    assert config.ollama_model == "qwen2.5:3b"
    assert config.unsloth_base_url == "http://127.0.0.1:8008"
    assert config.unsloth_hf_model == "unsloth/Qwen2.5-3B-Instruct"
    assert config.unsloth_load_in_4bit is True
    assert config.unsloth_max_seq_length == 1024
    assert config.cloud_base_url == "https://generativelanguage.googleapis.com/v1beta/openai/"
    assert config.cloud_model == "gemini-4-hydrogen"
    assert config.cloud_api_key == ""
    assert config.cloud_configured is False
    assert config.local_first is True
    assert config.max_completion_tokens == 256
    assert config.ollama_timeout_s == 75
    assert config.cloud_timeout_s == 45
    assert config.status_timeout_s == 8
    assert config.route_deadline_s == 90


def test_cloud_key_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "test-key")
    config = load_config(HYBRID_TOML)
    assert config.cloud_api_key == "test-key"
    assert config.cloud_configured is True


def test_unknown_backend_is_rejected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    bad = tmp_path / "hybrid.toml"
    text = HYBRID_TOML.read_text(encoding="utf-8").replace(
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
