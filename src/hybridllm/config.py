"""Load committed hybrid.toml and the cloud API key from the environment."""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ALLOWED_BACKENDS = frozenset({"ollama", "unsloth"})
CLOUD_KEY_ENV = "HYBRID_CLOUD_API_KEY"


class ConfigError(ValueError):
    """Raised when hybrid.toml is missing or invalid."""


@dataclass(frozen=True)
class HybridConfig:
    local_backend: str
    ollama_base_url: str
    ollama_model: str
    unsloth_base_url: str
    unsloth_model: str
    unsloth_hf_model: str
    unsloth_load_in_4bit: bool
    unsloth_max_seq_length: int
    cloud_base_url: str
    cloud_model: str
    cloud_api_key: str = field(repr=False)
    router_host: str
    router_port: int
    runs_dir: str
    checkpoints_dir: str
    datasets_dir: str
    modelfile: str
    max_local_chars: int
    cues: tuple[str, ...]
    local_first: bool
    max_completion_tokens: int
    ollama_timeout_s: int
    cloud_timeout_s: int
    status_timeout_s: int
    route_deadline_s: int

    @property
    def cloud_configured(self) -> bool:
        return bool(self.cloud_api_key)


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _default_config_path() -> Path:
    return _repo_root() / "config" / "hybrid.toml"


def _require_table(data: dict, name: str) -> dict:
    table = data.get(name)
    if not isinstance(table, dict):
        raise ConfigError(f"config/hybrid.toml is missing [{name}]")
    return table


def _require_str(table: dict, key: str, section: str) -> str:
    value = table.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ConfigError(f"[{section}].{key} must be a non-empty string")
    return value.strip()


def _optional_str(table: dict, key: str, section: str, default: str) -> str:
    if key not in table:
        return default
    return _require_str(table, key, section)


def _optional_bool(table: dict, key: str, section: str, default: bool) -> bool:
    if key not in table:
        return default
    value = table.get(key)
    if not isinstance(value, bool):
        raise ConfigError(f"[{section}].{key} must be a boolean")
    return value


def _optional_positive_int(table: dict, key: str, section: str, default: int) -> int:
    if key not in table:
        return default
    value = table.get(key)
    if not isinstance(value, int) or value < 1:
        raise ConfigError(f"[{section}].{key} must be a positive integer")
    return value


def load_config(path: Path | str | None = None) -> HybridConfig:
    """Read hybrid.toml and HYBRID_CLOUD_API_KEY. Empty key means cloud is off."""
    load_dotenv(_repo_root() / ".env", override=False)

    config_path = Path(path) if path is not None else _default_config_path()
    if not config_path.is_file():
        raise ConfigError(f"config file not found: {config_path}")

    with config_path.open("rb") as handle:
        data = tomllib.load(handle)

    backend = data.get("local_backend")
    if not isinstance(backend, str) or backend not in ALLOWED_BACKENDS:
        raise ConfigError(
            f"local_backend must be one of {sorted(ALLOWED_BACKENDS)}; got {backend!r}"
        )

    ollama = _require_table(data, "ollama")
    unsloth = _require_table(data, "unsloth")
    cloud = _require_table(data, "cloud")
    router = _require_table(data, "router")
    paths = _require_table(data, "paths")
    policy = _require_table(data, "policy")

    cues = policy.get("cues")
    if not isinstance(cues, list) or not all(isinstance(item, str) and item for item in cues):
        raise ConfigError("[policy].cues must be a list of non-empty strings")

    max_local_chars = policy.get("max_local_chars")
    if not isinstance(max_local_chars, int) or max_local_chars < 1:
        raise ConfigError("[policy].max_local_chars must be a positive integer")

    port = router.get("port")
    if not isinstance(port, int) or not (1 <= port <= 65535):
        raise ConfigError("[router].port must be an integer from 1 to 65535")

    api_key = os.environ.get(CLOUD_KEY_ENV, "").strip()
    timeouts = data.get("timeouts") if isinstance(data.get("timeouts"), dict) else {}

    return HybridConfig(
        local_backend=backend,
        ollama_base_url=_require_str(ollama, "base_url", "ollama"),
        ollama_model=_require_str(ollama, "model", "ollama"),
        unsloth_base_url=_require_str(unsloth, "base_url", "unsloth"),
        unsloth_model=_require_str(unsloth, "model", "unsloth"),
        unsloth_hf_model=_optional_str(
            unsloth, "hf_model", "unsloth", "unsloth/Qwen2.5-3B-Instruct"
        ),
        unsloth_load_in_4bit=_optional_bool(unsloth, "load_in_4bit", "unsloth", True),
        unsloth_max_seq_length=_optional_positive_int(
            unsloth, "max_seq_length", "unsloth", 1024
        ),
        cloud_base_url=_require_str(cloud, "base_url", "cloud"),
        cloud_model=_require_str(cloud, "model", "cloud"),
        cloud_api_key=api_key,
        router_host=_require_str(router, "host", "router"),
        router_port=port,
        runs_dir=_require_str(paths, "runs", "paths"),
        checkpoints_dir=_require_str(paths, "checkpoints", "paths"),
        datasets_dir=_require_str(paths, "datasets", "paths"),
        modelfile=_require_str(paths, "modelfile", "paths"),
        max_local_chars=max_local_chars,
        cues=tuple(cues),
        local_first=_optional_bool(policy, "local_first", "policy", False),
        max_completion_tokens=_optional_positive_int(
            policy, "max_completion_tokens", "policy", 256
        ),
        ollama_timeout_s=_optional_positive_int(
            timeouts, "ollama_seconds", "timeouts", 75
        ),
        cloud_timeout_s=_optional_positive_int(
            timeouts, "cloud_seconds", "timeouts", 45
        ),
        status_timeout_s=_optional_positive_int(
            timeouts, "status_seconds", "timeouts", 8
        ),
        route_deadline_s=_optional_positive_int(
            timeouts, "route_deadline_seconds", "timeouts", 90
        ),
    )
