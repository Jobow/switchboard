"""Host RBAC roles and helpers."""

from __future__ import annotations

ROLES = frozenset({"admin", "operator", "user"})
ADMIN_ROLES = frozenset({"admin"})
OPS_ROLES = frozenset({"admin", "operator"})
# Shared Bearer team tokens act as operator for CLI/admin APIs.
BEARER_EFFECTIVE_ROLE = "operator"


def normalize_role(role: str | None) -> str:
    value = (role or "user").strip().lower()
    if value not in ROLES:
        raise ValueError(f"role must be one of {sorted(ROLES)}; got {role!r}")
    return value


def role_at_least(role: str, allowed: frozenset[str]) -> bool:
    return normalize_role(role) in allowed
