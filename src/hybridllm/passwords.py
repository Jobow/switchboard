"""Username and password rules for Switchboard accounts."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets

_USERNAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$")
_MIN_PASSWORD = 8


class CredentialError(ValueError):
    """Raised when a username or password is not acceptable."""


def validate_username(username: str) -> str:
    clean = username.strip()
    if not _USERNAME.fullmatch(clean):
        raise CredentialError(
            "username must be 3-32 characters: letters, numbers, dot, underscore, hyphen"
        )
    return clean


def validate_password(password: str) -> str:
    if len(password) < _MIN_PASSWORD:
        raise CredentialError("password must be at least 8 characters")
    if len(password) > 200:
        raise CredentialError("password is too long")
    return password


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_hex, digest_hex = stored.split("$", 2)
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except ValueError:
        return False
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return hmac.compare_digest(digest, expected)


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
