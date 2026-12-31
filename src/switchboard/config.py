"""Load committed switchboard.toml and secrets from the environment."""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

from switchboard.auth import load_api_tokens

ALLOWED_BACKENDS = frozenset({"ollama", "unsloth"})
CLOUD_KEY_ENV = "SWITCHBOARD_CLOUD_API_KEY"
ALLOWED_PROFILES = frozenset({"chat", "code", "concise"})
MAX_INFLIGHT = 16


class ConfigError(ValueError):
    """Raised when switchboard.toml is missing or invalid."""


@dataclass(frozen=True)
class ProfileConfig:
    name: str
    system_prompt: str
    max_completion_tokens: int
    temperature: float


@dataclass(frozen=True)
class ContextConfig:
    """Budgets and retrieval knobs for production context packing."""

    max_input_tokens_local: int = 4096
    max_input_tokens_cloud: int = 24000
    recent_turns: int = 12
    summary_trigger_tokens: int = 1200
    chunk_tokens: int = 400
    chunk_overlap_tokens: int = 40
    retrieve_k_local: int = 4
    retrieve_k_cloud: int = 8
    embed_model: str = "nomic-embed-text"
    preview_chars: int = 400
    max_content_chars: int = 200_000


@dataclass(frozen=True)
class SwitchboardConfig:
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
    modelfile: str
    sqlite_path: str
    max_local_chars: int
    cues: tuple[str, ...]
    local_first: bool
    max_completion_tokens: int
    cloud_score_threshold: int
    history_weight: int
    ollama_timeout_s: int
    cloud_timeout_s: int
    status_timeout_s: int
    route_deadline_s: int
    local_ttft_s: int
    auth_enabled: bool
    api_tokens: tuple[str, ...] = field(repr=False)
    rate_limit_per_minute: int
    local_inflight: int
    cloud_inflight: int
    audit_dir: str
    audit_log_prompts: bool
    profiles: dict[str, ProfileConfig]
    context: ContextConfig = field(default_factory=ContextConfig)
    max_upload_bytes: int = 512 * 1024
    pricing_currency: str = "USD"
    cloud_input_per_million: float = 0.30
    cloud_output_per_million: float = 2.50
    local_input_per_million: float = 0.0
    local_output_per_million: float = 0.0
    auto_overflow_when_busy: bool = True
    auto_overflow_wait_seconds: int = 8

    @property
    def cloud_configured(self) -> bool:
        return bool(self.cloud_api_key)


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _default_config_path() -> Path:
    return _repo_root() / "config" / "switchboard.toml"


def _require_table(data: dict, name: str) -> dict:
    table = data.get(name)
    if not isinstance(table, dict):
        raise ConfigError(f"config/switchboard.toml is missing [{name}]")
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


def _optional_inflight(table: dict, key: str, section: str, default: int) -> int:
    value = _optional_positive_int(table, key, section, default)
    if value > MAX_INFLIGHT:
        raise ConfigError(
            f"[{section}].{key} must be between 1 and {MAX_INFLIGHT}"
        )
    return value


def _optional_nonneg_int(table: dict, key: str, section: str, default: int) -> int:
    if key not in table:
        return default
    value = table.get(key)
    if not isinstance(value, int) or value < 0:
        raise ConfigError(f"[{section}].{key} must be a non-negative integer")
    return value


def _optional_nonneg_float(table: dict, key: str, section: str, default: float) -> float:
    if key not in table:
        return default
    value = table.get(key)
    if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
        raise ConfigError(f"[{section}].{key} must be a non-negative number")
    return float(value)


def _load_profiles(data: dict) -> dict[str, ProfileConfig]:
    raw = data.get("profiles")
    if not isinstance(raw, dict) or not raw:
        return {
            "chat": ProfileConfig(
                name="chat",
                system_prompt=(
                    "Complete the user's task clearly. Prefer concrete output."
                ),
                max_completion_tokens=512,
                temperature=0.4,
            ),
            "code": ProfileConfig(
                name="code",
                system_prompt=(
                    "You are a careful coding assistant. Prefer correct, minimal code."
                ),
                max_completion_tokens=256,
                temperature=0.2,
            ),
            "concise": ProfileConfig(
                name="concise",
                system_prompt="Answer in as few words as possible while remaining correct.",
                max_completion_tokens=64,
                temperature=0.2,
            ),
        }
    profiles: dict[str, ProfileConfig] = {}
    for name, table in raw.items():
        if name not in ALLOWED_PROFILES:
            raise ConfigError(f"unknown profile {name!r}")
        if not isinstance(table, dict):
            raise ConfigError(f"[profiles.{name}] must be a table")
        temp = table.get("temperature", 0.3)
        if not isinstance(temp, (int, float)) or temp < 0:
            raise ConfigError(f"[profiles.{name}].temperature must be a non-negative number")
        profiles[name] = ProfileConfig(
            name=name,
            system_prompt=_require_str(table, "system_prompt", f"profiles.{name}"),
            max_completion_tokens=_optional_positive_int(
                table, "max_completion_tokens", f"profiles.{name}", 512
            ),
            temperature=float(temp),
        )
    for required in ALLOWED_PROFILES:
        if required not in profiles:
            raise ConfigError(f"missing [profiles.{required}]")
    return profiles


def load_config(path: Path | str | None = None) -> SwitchboardConfig:
    """Read switchboard.toml and environment secrets."""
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
    auth = data.get("auth") if isinstance(data.get("auth"), dict) else {}
    rate = data.get("rate_limit") if isinstance(data.get("rate_limit"), dict) else {}
    audit = data.get("audit") if isinstance(data.get("audit"), dict) else {}
    timeouts = data.get("timeouts") if isinstance(data.get("timeouts"), dict) else {}
    concurrency = (
        data.get("concurrency") if isinstance(data.get("concurrency"), dict) else {}
    )
    context_table = (
        data.get("context") if isinstance(data.get("context"), dict) else {}
    )
    uploads_table = (
        data.get("uploads") if isinstance(data.get("uploads"), dict) else {}
    )
    pricing_table = (
        data.get("pricing") if isinstance(data.get("pricing"), dict) else {}
    )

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
    tokens = load_api_tokens()
    auth_enabled = _optional_bool(auth, "enabled", "auth", True)
    if auth_enabled and not tokens:
        raise ConfigError(
            "auth is enabled but SWITCHBOARD_API_TOKENS is empty; set at least one token"
        )

    ollama_base = os.environ.get("SWITCHBOARD_OLLAMA_BASE_URL", "").strip() or _require_str(
        ollama, "base_url", "ollama"
    )
    unsloth_base = os.environ.get("SWITCHBOARD_UNSLOTH_BASE_URL", "").strip() or _require_str(
        unsloth, "base_url", "unsloth"
    )

    return SwitchboardConfig(
        local_backend=backend,
        ollama_base_url=ollama_base,
        ollama_model=_require_str(ollama, "model", "ollama"),
        unsloth_base_url=unsloth_base,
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
        modelfile=_require_str(paths, "modelfile", "paths"),
        sqlite_path=_optional_str(paths, "sqlite", "paths", "data/app.sqlite"),
        max_local_chars=max_local_chars,
        cues=tuple(cues),
        local_first=_optional_bool(policy, "local_first", "policy", False),
        max_completion_tokens=_optional_positive_int(
            policy, "max_completion_tokens", "policy", 512
        ),
        cloud_score_threshold=_optional_positive_int(
            policy, "cloud_score_threshold", "policy", 4
        ),
        history_weight=_optional_nonneg_int(policy, "history_weight", "policy", 1),
        ollama_timeout_s=_optional_positive_int(
            timeouts, "ollama_seconds", "timeouts", 360
        ),
        cloud_timeout_s=_optional_positive_int(
            timeouts, "cloud_seconds", "timeouts", 45
        ),
        status_timeout_s=_optional_positive_int(
            timeouts, "status_seconds", "timeouts", 8
        ),
        route_deadline_s=_optional_positive_int(
            timeouts, "route_deadline_seconds", "timeouts", 480
        ),
        local_ttft_s=_optional_positive_int(
            timeouts, "local_ttft_seconds", "timeouts", 35
        ),
        auth_enabled=auth_enabled,
        api_tokens=tokens,
        rate_limit_per_minute=_optional_positive_int(
            rate, "requests_per_minute", "rate_limit", 30
        ),
        local_inflight=_optional_inflight(
            concurrency, "local_inflight", "concurrency", 4
        ),
        cloud_inflight=_optional_inflight(
            concurrency, "cloud_inflight", "concurrency", 4
        ),
        auto_overflow_when_busy=_optional_bool(
            concurrency, "auto_overflow_when_busy", "concurrency", True
        ),
        auto_overflow_wait_seconds=_optional_positive_int(
            concurrency, "auto_overflow_wait_seconds", "concurrency", 8
        ),
        audit_dir=_optional_str(audit, "dir", "audit", "data/audit"),
        audit_log_prompts=_optional_bool(audit, "log_prompts", "audit", False),
        profiles=_load_profiles(data),
        context=ContextConfig(
            max_input_tokens_local=_optional_positive_int(
                context_table, "max_input_tokens_local", "context", 4096
            ),
            max_input_tokens_cloud=_optional_positive_int(
                context_table, "max_input_tokens_cloud", "context", 24000
            ),
            recent_turns=_optional_positive_int(
                context_table, "recent_turns", "context", 12
            ),
            summary_trigger_tokens=_optional_positive_int(
                context_table, "summary_trigger_tokens", "context", 1200
            ),
            chunk_tokens=_optional_positive_int(
                context_table, "chunk_tokens", "context", 400
            ),
            chunk_overlap_tokens=_optional_nonneg_int(
                context_table, "chunk_overlap_tokens", "context", 40
            ),
            retrieve_k_local=_optional_positive_int(
                context_table, "retrieve_k_local", "context", 4
            ),
            retrieve_k_cloud=_optional_positive_int(
                context_table, "retrieve_k_cloud", "context", 8
            ),
            embed_model=_optional_str(
                context_table, "embed_model", "context", "nomic-embed-text"
            ),
            preview_chars=_optional_positive_int(
                context_table, "preview_chars", "context", 400
            ),
            max_content_chars=_optional_positive_int(
                context_table, "max_content_chars", "context", 200_000
            ),
        ),
        max_upload_bytes=_load_max_upload_bytes(uploads_table),
        pricing_currency=_optional_str(pricing_table, "currency", "pricing", "USD"),
        cloud_input_per_million=_optional_nonneg_float(
            pricing_table, "cloud_input_per_million", "pricing", 0.30
        ),
        cloud_output_per_million=_optional_nonneg_float(
            pricing_table, "cloud_output_per_million", "pricing", 2.50
        ),
        local_input_per_million=_optional_nonneg_float(
            pricing_table, "local_input_per_million", "pricing", 0.0
        ),
        local_output_per_million=_optional_nonneg_float(
            pricing_table, "local_output_per_million", "pricing", 0.0
        ),
    )


def _load_max_upload_bytes(uploads_table: dict) -> int:
    from switchboard.uploads import (
        DEFAULT_MAX_UPLOAD_BYTES,
        validate_max_upload_bytes,
    )

    raw = _optional_positive_int(
        uploads_table, "max_bytes", "uploads", DEFAULT_MAX_UPLOAD_BYTES
    )
    try:
        return validate_max_upload_bytes(raw)
    except ValueError as exc:
        raise ConfigError(str(exc)) from exc
