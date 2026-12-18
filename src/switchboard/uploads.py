"""Validate text uploads before they enter chat context."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

MAX_UPLOAD_BYTES = 512 * 1024
# Keep excerpts short enough that local models stay responsive.
MAX_EXCERPT_CHARS = 4_000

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


def excerpt_from_upload(filename: str, data: bytes) -> str:
    name = Path(filename or "").name
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise UploadError("unsupported file type")
    if len(data) > MAX_UPLOAD_BYTES:
        raise UploadError("file is larger than 512 KB")
    if suffix == ".pdf":
        text = _excerpt_pdf(data)
    else:
        if b"\x00" in data:
            raise UploadError("file is not text")
        text = data.decode("utf-8", errors="replace").strip()
        if not text:
            raise UploadError("file is empty")
    if len(text) > MAX_EXCERPT_CHARS:
        return text[:MAX_EXCERPT_CHARS]
    return text
