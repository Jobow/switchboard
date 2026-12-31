import pytest

from switchboard.uploads import UploadError, extract_upload


def _pdf_with_text(payload: str) -> bytes:
    """Minimal PDF 1.4 with a single text-showing content stream."""
    # Escape parentheses for PDF string literals.
    safe = payload.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    content = f"BT /F1 24 Tf 100 700 Td ({safe}) Tj ET"
    content_bytes = content.encode("latin-1")
    objects = [
        b"1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
        b"2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
        (
            b"3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n"
        ),
        (
            f"4 0 obj<< /Length {len(content_bytes)} >>stream\n".encode("latin-1")
            + content_bytes
            + b"\nendstream\nendobj\n"
        ),
        b"5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
    out.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        out.extend(f"{offset:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        (
            f"trailer<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("latin-1")
    )
    return bytes(out)


def test_pdf_text_extracted() -> None:
    data = _pdf_with_text("Hello Switchboard PDF")
    extracted = extract_upload("notes.pdf", data)
    assert "Hello Switchboard PDF" in extracted.content
    assert "Hello Switchboard PDF" in extracted.excerpt


def test_unsupported_type_rejected() -> None:
    with pytest.raises(UploadError, match="unsupported"):
        extract_upload("photo.png", b"not-a-png")
