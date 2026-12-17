"""Bearer token auth for small-team host access."""

from __future__ import annotations

import hashlib
import hmac
import os

AUTH_TOKENS_ENV = "SWITCHBOARD_API_TOKENS"


def load_api_tokens() -> tuple[str, ...]:
    raw = os.environ.get(AUTH_TOKENS_ENV, "").strip()
    if not raw:
        return ()
    return tuple(part.strip() for part in raw.split(",") if part.strip())


def token_fingerprint(token: str) -> str:
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return digest[:12]


def extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() != "bearer" or not value.strip():
        return None
    return value.strip()


def verify_bearer(authorization: str | None, tokens: tuple[str, ...]) -> str | None:
    """Return the matching token if valid; otherwise None."""
    presented = extract_bearer(authorization)
    if presented is None or not tokens:
        return None
    for allowed in tokens:
        if hmac.compare_digest(presented, allowed):
            return presented
    return None
