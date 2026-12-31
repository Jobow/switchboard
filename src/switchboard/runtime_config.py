"""Effective host routing + ops config: TOML defaults overlaid by DB host_settings."""

from __future__ import annotations

import copy
import threading
from dataclasses import replace
from typing import Any, Callable

from switchboard.config import MAX_INFLIGHT, ProfileConfig, SwitchboardConfig

ROUTING_KEY = "routing"
HOST_KEY = "host"

RESTART_REQUIRED_ROUTING = frozenset(
    {"unsloth_hf_model", "unsloth_load_in_4bit", "unsloth_max_seq_length"}
)
ALLOWED_LOCAL_BACKENDS = frozenset({"ollama", "unsloth"})
HOST_CONCURRENCY_KEYS = (
    "local_inflight",
    "cloud_inflight",
    "auto_overflow_when_busy",
    "auto_overflow_wait_seconds",
)


def _positive_int(value: Any, *, name: str) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a positive integer") from exc
    if number < 1:
        raise ValueError(f"{name} must be a positive integer")
    return number


def _inflight_int(value: Any, *, name: str) -> int:
    number = _positive_int(value, name=name)
    if number > MAX_INFLIGHT:
        raise ValueError(f"{name} must be between 1 and {MAX_INFLIGHT}")
    return number


def _non_negative_int(value: Any, *, name: str) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a non-negative integer") from exc
    if number < 0:
        raise ValueError(f"{name} must be a non-negative integer")
    return number


class RuntimeConfigStore:
    """Process-wide mutable overlay for routing/host knobs."""

    def __init__(self, base: SwitchboardConfig) -> None:
        self._lock = threading.RLock()
        self._base = base
        self._effective = base
        self._routing_source = "toml"
        self._host_source = "toml"
        self._on_reload: list[Callable[[SwitchboardConfig], None]] = []

    @property
    def effective(self) -> SwitchboardConfig:
        with self._lock:
            return self._effective

    def subscribe(self, callback: Callable[[SwitchboardConfig], None]) -> None:
        self._on_reload.append(callback)

    def bootstrap_from_directory(self, directory: Any | None) -> None:
        if directory is None:
            return
        routing = directory.get_host_setting(ROUTING_KEY)
        host = directory.get_host_setting(HOST_KEY)
        with self._lock:
            cfg = self._base
            if isinstance(routing, dict):
                cfg = _apply_routing(cfg, routing)
                self._routing_source = "db"
            if isinstance(host, dict):
                cfg = _apply_host(cfg, _clamp_overlay_inflight(host))
                self._host_source = "db"
            self._swap(cfg)

    def routing_document(self) -> dict[str, Any]:
        cfg = self.effective
        return {
            "source": self._routing_source,
            "local_backend": cfg.local_backend,
            "ollama": {
                "base_url": cfg.ollama_base_url,
                "model": cfg.ollama_model,
            },
            "cloud": {
                "base_url": cfg.cloud_base_url,
                "model": cfg.cloud_model,
            },
            "unsloth": {
                "base_url": cfg.unsloth_base_url,
                "model": cfg.unsloth_model,
                "hf_model": cfg.unsloth_hf_model,
                "load_in_4bit": cfg.unsloth_load_in_4bit,
                "max_seq_length": cfg.unsloth_max_seq_length,
            },
            "policy": {
                "local_first": cfg.local_first,
                "cloud_score_threshold": cfg.cloud_score_threshold,
                "max_local_chars": cfg.max_local_chars,
                "history_weight": cfg.history_weight,
                "max_completion_tokens": cfg.max_completion_tokens,
                "cues": list(cfg.cues),
            },
            "timeouts": {
                "ollama_seconds": cfg.ollama_timeout_s,
                "cloud_seconds": cfg.cloud_timeout_s,
                "status_seconds": cfg.status_timeout_s,
                "route_deadline_seconds": cfg.route_deadline_s,
                "local_ttft_seconds": cfg.local_ttft_s,
            },
            "profiles": {
                name: {
                    "system_prompt": profile.system_prompt,
                    "temperature": profile.temperature,
                    "max_completion_tokens": profile.max_completion_tokens,
                }
                for name, profile in cfg.profiles.items()
            },
            "restart_required_fields": sorted(RESTART_REQUIRED_ROUTING),
        }

    def host_document(self) -> dict[str, Any]:
        cfg = self.effective
        return {
            "source": self._host_source,
            "rate_limit": {"requests_per_minute": cfg.rate_limit_per_minute},
            "concurrency": {
                "local_inflight": cfg.local_inflight,
                "cloud_inflight": cfg.cloud_inflight,
                "auto_overflow_when_busy": cfg.auto_overflow_when_busy,
                "auto_overflow_wait_seconds": cfg.auto_overflow_wait_seconds,
            },
            "audit": {
                "log_prompts": cfg.audit_log_prompts,
                "dir": cfg.audit_dir,
            },
            "auth": {"enabled": cfg.auth_enabled},
            "uploads": {"max_bytes": cfg.max_upload_bytes},
        }

    def update_routing(
        self,
        patch: dict[str, Any],
        *,
        directory: Any | None,
        updated_by: str | None,
    ) -> dict[str, Any]:
        with self._lock:
            merged = _merge_routing_patch(self.routing_document(), patch)
            cfg = _apply_routing(self._base, merged)
            # Re-apply host overlay so routing update doesn't drop host knobs.
            host_doc = self.host_document()
            cfg = _apply_host(cfg, host_doc)
            if directory is not None:
                directory.set_host_setting(
                    ROUTING_KEY, _routing_persist_payload(merged), updated_by=updated_by
                )
            self._routing_source = "db"
            self._swap(cfg)
            return self.routing_document()

    def reset_routing(
        self, *, directory: Any | None, updated_by: str | None
    ) -> dict[str, Any]:
        with self._lock:
            if directory is not None:
                directory.delete_host_setting(ROUTING_KEY)
            host_doc = (
                directory.get_host_setting(HOST_KEY) if directory is not None else None
            )
            cfg = self._base
            if isinstance(host_doc, dict):
                cfg = _apply_host(cfg, _clamp_overlay_inflight(host_doc))
                self._host_source = "db"
            self._routing_source = "toml"
            self._swap(cfg)
            return self.routing_document()

    def update_host(
        self,
        patch: dict[str, Any],
        *,
        directory: Any | None,
        updated_by: str | None,
    ) -> dict[str, Any]:
        with self._lock:
            merged = _merge_host_patch(self.host_document(), patch)
            cfg = _apply_host(self._effective, merged)
            if directory is not None:
                directory.set_host_setting(
                    HOST_KEY, _host_persist_payload(merged), updated_by=updated_by
                )
            self._host_source = "db"
            self._swap(cfg)
            return self.host_document()

    def reset_host(
        self, *, directory: Any | None, updated_by: str | None
    ) -> dict[str, Any]:
        _ = updated_by
        with self._lock:
            if directory is not None:
                directory.delete_host_setting(HOST_KEY)
            routing_doc = (
                directory.get_host_setting(ROUTING_KEY) if directory is not None else None
            )
            cfg = self._base
            if isinstance(routing_doc, dict):
                cfg = _apply_routing(cfg, routing_doc)
                self._routing_source = "db"
            self._host_source = "toml"
            self._swap(cfg)
            return self.host_document()

    def _swap(self, cfg: SwitchboardConfig) -> None:
        self._effective = cfg
        for callback in list(self._on_reload):
            try:
                callback(cfg)
            except Exception:
                pass


def _routing_persist_payload(doc: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(doc)
    out.pop("source", None)
    out.pop("restart_required_fields", None)
    # Don't persist read-only URLs as required fields; keep models.
    if "ollama" in out:
        out["ollama"] = {"model": out["ollama"].get("model")}
    if "cloud" in out:
        out["cloud"] = {"model": out["cloud"].get("model")}
    return out


def _host_persist_payload(doc: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(doc)
    out.pop("source", None)
    out.pop("live", None)
    if "audit" in out:
        out["audit"] = {"log_prompts": bool(out["audit"].get("log_prompts"))}
    if "auth" in out:
        out.pop("auth", None)  # auth.enabled stays TOML/env
    if isinstance(out.get("concurrency"), dict):
        out["concurrency"] = {
            key: out["concurrency"][key]
            for key in HOST_CONCURRENCY_KEYS
            if key in out["concurrency"]
        }
    return out


def _merge_routing_patch(current: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(current)
    for key in (
        "local_backend",
        "ollama",
        "cloud",
        "unsloth",
        "policy",
        "timeouts",
        "profiles",
    ):
        if key not in patch:
            continue
        if isinstance(patch[key], dict) and isinstance(merged.get(key), dict):
            merged[key] = {**merged[key], **patch[key]}
            if key == "profiles":
                for name, profile_patch in patch[key].items():
                    if isinstance(profile_patch, dict):
                        merged[key][name] = {
                            **(merged[key].get(name) or {}),
                            **profile_patch,
                        }
        else:
            merged[key] = patch[key]
    return merged


def _merge_host_patch(current: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(current)
    for key in ("rate_limit", "concurrency", "audit", "uploads"):
        if key in patch and isinstance(patch[key], dict):
            incoming = patch[key]
            if key == "concurrency":
                incoming = {
                    field: incoming[field]
                    for field in HOST_CONCURRENCY_KEYS
                    if field in incoming
                }
            merged[key] = {**(merged.get(key) or {}), **incoming}
    return merged


def _clamp_overlay_inflight(host: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(host)
    concurrency = dict(out.get("concurrency") or {})
    for key in ("local_inflight", "cloud_inflight"):
        if key not in concurrency:
            continue
        try:
            number = int(concurrency[key])
        except (TypeError, ValueError):
            continue
        concurrency[key] = min(MAX_INFLIGHT, max(1, number))
    if concurrency:
        out["concurrency"] = concurrency
    return out


def _apply_routing(base: SwitchboardConfig, doc: dict[str, Any]) -> SwitchboardConfig:
    policy = doc.get("policy") or {}
    timeouts = doc.get("timeouts") or {}
    ollama = doc.get("ollama") or {}
    cloud = doc.get("cloud") or {}
    unsloth = doc.get("unsloth") or {}
    profiles_doc = doc.get("profiles") or {}

    profiles = dict(base.profiles)
    for name, pdata in profiles_doc.items():
        if not isinstance(pdata, dict):
            continue
        current = profiles.get(name)
        if current is None:
            continue
        tokens = pdata.get("max_completion_tokens", current.max_completion_tokens)
        profiles[name] = ProfileConfig(
            name=name,
            system_prompt=str(pdata.get("system_prompt", current.system_prompt)),
            max_completion_tokens=_positive_int(
                tokens, name=f"profiles.{name}.max_completion_tokens"
            ),
            temperature=float(pdata.get("temperature", current.temperature)),
        )

    cues = policy.get("cues", list(base.cues))
    if isinstance(cues, str):
        cues = [c.strip() for c in cues.split(",") if c.strip()]
    cue_tuple = tuple(str(c) for c in cues)

    if "local_backend" in doc and doc.get("local_backend") not in (None, ""):
        local_backend = str(doc.get("local_backend"))
        if local_backend not in ALLOWED_LOCAL_BACKENDS:
            raise ValueError("local_backend must be ollama or unsloth")
    else:
        local_backend = base.local_backend

    return replace(
        base,
        local_backend=local_backend,
        ollama_model=str(ollama.get("model") or base.ollama_model),
        cloud_model=str(cloud.get("model") or base.cloud_model),
        unsloth_model=str(unsloth.get("model") or base.unsloth_model),
        unsloth_hf_model=str(unsloth.get("hf_model") or base.unsloth_hf_model),
        unsloth_load_in_4bit=bool(
            unsloth.get("load_in_4bit", base.unsloth_load_in_4bit)
        ),
        unsloth_max_seq_length=_positive_int(
            unsloth.get("max_seq_length", base.unsloth_max_seq_length),
            name="unsloth.max_seq_length",
        ),
        local_first=bool(policy.get("local_first", base.local_first)),
        cloud_score_threshold=_non_negative_int(
            policy.get("cloud_score_threshold", base.cloud_score_threshold),
            name="policy.cloud_score_threshold",
        ),
        max_local_chars=_positive_int(
            policy.get("max_local_chars", base.max_local_chars),
            name="policy.max_local_chars",
        ),
        history_weight=_non_negative_int(
            policy.get("history_weight", base.history_weight),
            name="policy.history_weight",
        ),
        max_completion_tokens=_positive_int(
            policy.get("max_completion_tokens", base.max_completion_tokens),
            name="policy.max_completion_tokens",
        ),
        cues=cue_tuple,
        ollama_timeout_s=_positive_int(
            timeouts.get("ollama_seconds", base.ollama_timeout_s),
            name="timeouts.ollama_seconds",
        ),
        cloud_timeout_s=_positive_int(
            timeouts.get("cloud_seconds", base.cloud_timeout_s),
            name="timeouts.cloud_seconds",
        ),
        status_timeout_s=_positive_int(
            timeouts.get("status_seconds", base.status_timeout_s),
            name="timeouts.status_seconds",
        ),
        route_deadline_s=_positive_int(
            timeouts.get("route_deadline_seconds", base.route_deadline_s),
            name="timeouts.route_deadline_seconds",
        ),
        local_ttft_s=_positive_int(
            timeouts.get("local_ttft_seconds", base.local_ttft_s),
            name="timeouts.local_ttft_seconds",
        ),
        profiles=profiles,
    )


def _apply_host(base: SwitchboardConfig, doc: dict[str, Any]) -> SwitchboardConfig:
    from switchboard.uploads import validate_max_upload_bytes

    rate = doc.get("rate_limit") or {}
    concurrency = doc.get("concurrency") or {}
    audit = doc.get("audit") or {}
    uploads = doc.get("uploads") or {}
    overflow_raw = concurrency.get(
        "auto_overflow_when_busy", base.auto_overflow_when_busy
    )
    if not isinstance(overflow_raw, bool):
        raise ValueError("concurrency.auto_overflow_when_busy must be a boolean")
    return replace(
        base,
        rate_limit_per_minute=_positive_int(
            rate.get("requests_per_minute", base.rate_limit_per_minute),
            name="rate_limit.requests_per_minute",
        ),
        local_inflight=_inflight_int(
            concurrency.get("local_inflight", base.local_inflight),
            name="concurrency.local_inflight",
        ),
        cloud_inflight=_inflight_int(
            concurrency.get("cloud_inflight", base.cloud_inflight),
            name="concurrency.cloud_inflight",
        ),
        auto_overflow_when_busy=overflow_raw,
        auto_overflow_wait_seconds=_positive_int(
            concurrency.get(
                "auto_overflow_wait_seconds", base.auto_overflow_wait_seconds
            ),
            name="concurrency.auto_overflow_wait_seconds",
        ),
        audit_log_prompts=bool(audit.get("log_prompts", base.audit_log_prompts)),
        max_upload_bytes=validate_max_upload_bytes(
            uploads.get("max_bytes", base.max_upload_bytes)
        ),
    )


def bootstrap_admin_from_env(directory: Any) -> Any | None:
    """Create first admin from SWITCHBOARD_BOOTSTRAP_ADMIN=user:pass if none exist."""
    import os

    if directory.count_admins() > 0:
        return None
    raw = os.environ.get("SWITCHBOARD_BOOTSTRAP_ADMIN", "").strip()
    if not raw or ":" not in raw:
        return None
    username, _, password = raw.partition(":")
    if not username or not password:
        return None
    user, _ = directory.create_user(username, password, role="admin")
    return user
