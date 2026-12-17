"""Remove secrets from error text and logs."""

from __future__ import annotations


def redact_secrets(text: str, *secrets: str) -> str:
    cleaned = text
    for secret in secrets:
        if secret:
            cleaned = cleaned.replace(secret, "[redacted]")
    return cleaned
