"""Validate text uploads before they enter chat context."""

from __future__ import annotations

import hashlib
import mimetypes
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

DEFAULT_MAX_UPLOAD_BYTES = 512 * 1024
MIN_UPLOAD_BYTES = 32 * 1024
MAX_UPLOAD_BYTES_CAP = 20 * 1024 * 1024
# Multipart wrappers sit above the file bytes; keep a small ingest cushion.
UPLOAD_BODY_OVERHEAD_BYTES = 256 * 1024
# Back-compat alias used by older callers/tests.
MAX_UPLOAD_BYTES = DEFAULT_MAX_UPLOAD_BYTES
# UI preview length; full content is stored separately for retrieval.
MAX_EXCERPT_CHARS = 4_000
DEFAULT_PREVIEW_CHARS = 400
DEFAULT_MAX_CONTENT_CHARS = 200_000

ALLOWED_SUFFIXES = frozenset(
    {
        ".txt",
        ".md",
        ".markdown",
        ".json",
        ".csv",
        ".py",
        ".ts",
        ".tsx",
        ".js",
        ".jsx",
        ".css",
        ".html",
        ".toml",
        ".yml",
        ".yaml",
        ".sql",
        ".rs",
        ".go",
        ".java",
        ".xml",
        ".log",
        ".pdf",
    }
)


class UploadError(ValueError):
    """Raised when an upload cannot be used as text context."""


def validate_max_upload_bytes(value: int) -> int:
    """Return a host upload cap within the allowed min/max range."""
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError("uploads.max_bytes must be an integer") from exc
    if number < MIN_UPLOAD_BYTES or number > MAX_UPLOAD_BYTES_CAP:
        raise ValueError(
            f"uploads.max_bytes must be from {MIN_UPLOAD_BYTES} to {MAX_UPLOAD_BYTES_CAP}"
        )
    return number


def format_upload_limit(max_bytes: int) -> str:
    size = max(1, int(max_bytes))
    if size % (1024 * 1024) == 0:
        return f"{size // (1024 * 1024)} MB"
    if size % 1024 == 0:
        return f"{size // 1024} KB"
    return f"{size} bytes"


@dataclass(frozen=True)
class ExtractedUpload:
    content: str
    excerpt: str
    mime: str
    sha256: str
    byte_size: int


def _excerpt_pdf(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - optional at runtime
        raise UploadError(
            "PDF support requires pypdf (pip install pypdf)"
        ) from exc
    try:
        reader = PdfReader(BytesIO(data))
    except Exception as exc:
        raise UploadError("could not read PDF") from exc
    parts: list[str] = []
    for page in reader.pages:
        try:
            text = page.extract_text() or ""
        except Exception:
            continue
        if text.strip():
            parts.append(text.strip())
    joined = "\n\n".join(parts).strip()
    if not joined:
        raise UploadError("PDF has no extractable text")
    return joined


def _raw_text(
    filename: str, data: bytes, *, max_upload_bytes: int
) -> tuple[str, str]:
    name = Path(filename or "").name
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise UploadError("unsupported file type")
    if len(data) > max_upload_bytes:
        raise UploadError(
            f"file is larger than {format_upload_limit(max_upload_bytes)}"
        )
    if suffix == ".pdf":
        text = _excerpt_pdf(data)
        mime = "application/pdf"
    else:
        if b"\x00" in data:
            raise UploadError("file is not text")
        text = data.decode("utf-8", errors="replace").strip()
        if not text:
            raise UploadError("file is empty")
        mime = mimetypes.guess_type(name)[0] or "text/plain"
    return text, mime


def extract_upload(
    filename: str,
    data: bytes,
    *,
    preview_chars: int = DEFAULT_PREVIEW_CHARS,
    max_content_chars: int = DEFAULT_MAX_CONTENT_CHARS,
    max_upload_bytes: int = DEFAULT_MAX_UPLOAD_BYTES,
) -> ExtractedUpload:
    """Extract full text plus a short UI preview."""
    cap = max(1, int(max_upload_bytes))
    text, mime = _raw_text(filename, data, max_upload_bytes=cap)
    if len(text) > max_content_chars:
        text = text[:max_content_chars]
    preview_budget = max(32, min(int(preview_chars), MAX_EXCERPT_CHARS))
    excerpt = text if len(text) <= preview_budget else text[:preview_budget]
    return ExtractedUpload(
        content=text,
        excerpt=excerpt,
        mime=mime,
        sha256=hashlib.sha256(data).hexdigest(),
        byte_size=len(data),
    )


def excerpt_from_upload(filename: str, data: bytes) -> str:
    """Back-compat helper: return a preview/capped excerpt only."""
    extracted = extract_upload(
        filename,
        data,
        preview_chars=MAX_EXCERPT_CHARS,
        max_content_chars=MAX_EXCERPT_CHARS,
    )
    return extracted.excerpt
