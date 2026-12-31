"""Detect referential and document follow-ups that must keep the latest draft."""

from __future__ import annotations

import re

_DOCUMENT_WRAP = "write a complete standalone markdown document"
_FILE_ACTIONS = re.compile(r"\b(generate|create|export|download)\b", re.I)
_FILE_WORDS = re.compile(
    r"\b(pdfs?|resumes?|cvs?|docx|documents?|markdown|word)\b", re.I
)
_WRITE_RESUME = re.compile(r"\bwrite\s+(?:a\s+)?(?:resume|cv)\b", re.I)
_REFERENTIAL = re.compile(r"\b(this|that|these|those|it|them)\b", re.I)
_REWRITE = re.compile(
    r"\b(expand|rewrite|align|tailor|update|detail|refine|improve|polish|revise)\b",
    re.I,
)
_CV_WORDS = re.compile(r"\b(cv|resume|curriculum)\b", re.I)
_ANALYSIS = re.compile(
    r"\b(analy[sz]e|analysis|review|assess|summari[sz]e|evaluate|examine)\b",
    re.I,
)
_LOOK_INTO = re.compile(r"\blook(?:\s+\w+){0,3}\s+into\b", re.I)
_MD_SECTION = re.compile(r"^#{1,6}[ \t]+(.+?)\s*$")
_BOLD_SECTION = re.compile(r"^\*\*(.+?)\*\*:?\s*$")
_COLON_SECTION = re.compile(r"^([A-Za-z][A-Za-z0-9 &/+:-]{1,50}):\s*$")
_LIST_PREFIX = re.compile(r"^(?:[-*+]|\d+\.)[ \t]+")
_EDU_SECTION_KEYS = frozenset({"education", "education training", "education and training"})
_BRACKET = re.compile(r"\[([^\]\n]{1,60})\](?!\()")
_DATEISH = re.compile(r"^\d")
_CURRENTISH = re.compile(r"^(current|present|now)$", re.I)
_EDU_LINE = re.compile(
    r"(?i)(bachelor|master|bsc|msc|mba|phd|diploma|university|college|"
    r"school|education|training|city:|country:|website:|field|eqf|"
    r"degree|campus|\d{4}|\[)"
)
_TEMPLATE_PHRASE = re.compile(
    r"\b(university name|graduation date|company name|your name|"
    r"insert relevant|personal contact)\b",
    re.I,
)
_EDU_HEADING = re.compile(
    r"(?im)^[ \t]*(?:[-*+]|\d+\.)?[ \t]*(?:#{1,6}[ \t]*)?(?:\d+\.[ \t]*)?(?:\*\*)?[ \t]*"
    r"education(?:[ \t]*(?:&|and)[ \t]*training)?[ \t]*:?"
    r"[ \t]*(?:\*\*)?[ \t]*:?[ \t]*$"
)
_ANALYSIS_RESTART = re.compile(
    r"(?im)^(?:#{1,6}[ \t]+)?(?:\*\*)?(?:analysis of attachments|"
    r"let'?s analyze(?: your)?(?: cv| resume| document)?)\b.*$"
)
_MD_HEADING = re.compile(r"^(#{1,6})\s+")
_PLAIN_HEADING = re.compile(r"^[A-Z][A-Z0-9 &/]{3,}$")
_FENCE = re.compile(
    r"^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*",
    re.I,
)
_TRAILER = re.compile(
    r"\n+(?:This document is a complete[^\n]*|"
    r"Please let me know[^\n]*|"
    r"This expanded CV[^\n]*|"
    r"This is a PDF version[\s\S]*|"
    r"Please note that PDF[^\n]*)\s*$",
    re.I,
)
_H1 = re.compile(r"(?m)^#[ \t]+\S.*$")
_RESTART_TITLE = re.compile(
    r"(?im)^(?:#{1,6}[ \t]+)?[^\n]{0,80}\b(?:resume|cv)\b(?:[ \t]*\([^)]+\))?[ \t]*$"
)
_TRAILING_RULE = re.compile(r"(?:\n[ \t]*---+[ \t]*)+$")
_DRAFT_QUERY_CHARS = 1200
_MAX_EMBED_CHARS = 1800
_STUB_CHAR_LIMIT = 800


def is_document_request(text: str) -> bool:
    """True when the user asked to produce or export a file-like document."""
    value = (text or "").strip()
    if not value:
        return False
    if _DOCUMENT_WRAP in value.lower():
        return True
    if _WRITE_RESUME.search(value):
        return True
    return bool(_FILE_ACTIONS.search(value) and _FILE_WORDS.search(value))


def is_referential_followup(text: str) -> bool:
    """True when the turn points at earlier work with this/that/it."""
    return bool(_REFERENTIAL.search(text or ""))


def is_analysis_request(text: str) -> bool:
    """True when the user asked to analyze, review, or look into attached work."""
    value = (text or "").strip()
    if not value or is_document_request(value):
        return False
    return bool(_ANALYSIS.search(value) or _LOOK_INTO.search(value))


def should_pin_latest_draft(text: str) -> bool:
    """True when packing must keep the latest assistant draft in the prompt."""
    return is_document_request(text) or needs_source_coverage(text)


def needs_source_coverage(text: str) -> bool:
    """True when retrieval must cover the start and end of attached source files."""
    value = (text or "").strip()
    if is_document_request(value):
        return True
    return bool(_REWRITE.search(value) and (_CV_WORDS.search(value) or is_referential_followup(value)))


def needs_document_grounding(text: str, *, has_attachments: bool = False) -> bool:
    """True when a turn should use attached documents and document-style cleanup."""
    if has_attachments:
        return True
    value = (text or "").strip()
    if not value:
        return False
    if is_document_request(value) or needs_source_coverage(value):
        return True
    return bool(_ANALYSIS.search(value) or _LOOK_INTO.search(value))


def should_sanitize_reply(text: str, *, has_attachments: bool = False) -> bool:
    """True when a reply should drop fences, trailers, and repeated sections."""
    return is_document_request(text) or needs_document_grounding(
        text, has_attachments=has_attachments
    )


def _normalize_doc_text(text: str) -> str:
    return (text or "").replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")


def has_template_placeholders(text: str) -> bool:
    """True for template blanks such as University Name or [Graduation Date]."""
    body = _normalize_doc_text(text)
    if _TEMPLATE_PHRASE.search(body):
        return True
    for match in _BRACKET.finditer(body):
        inner = match.group(1).strip()
        if _DATEISH.match(inner) or _CURRENTISH.match(inner):
            continue
        if re.search(r"[A-Za-z]", inner):
            return True
    return False


def is_failed_document_stub(text: str) -> bool:
    """True for short placeholder drafts that should not replace a real rewrite."""
    body = (text or "").strip()
    if not body:
        return True
    return len(body) < _STUB_CHAR_LIMIT and has_template_placeholders(body)


_ANALYSIS_DRAFT = re.compile(
    r"(?im)^(?:#{1,6}[ \t]+)?(?:\*\*)?(?:findings|strengths|gaps|recommendations)\b"
)


def is_analysis_draft(text: str) -> bool:
    """True when an assistant reply is analysis commentary rather than a rewrite."""
    return bool(_ANALYSIS_DRAFT.search(_normalize_doc_text(text)))


_CV_RESTATE_KEYS = frozenset(
    {
        "professional experience",
        "work experience",
        "experience",
        "education",
        "skills",
        "skills languages",
        "languages",
        "professional summary",
        "summary",
        "contact",
        "employment",
        "employment history",
    }
)
_ANALYZE_PREAMBLE = re.compile(
    r"(?i)let'?s analyze|here is an analysis|certainly.{0,40}analy"
)


def is_source_restatement(text: str) -> bool:
    """True when a reply copies attached-file headings instead of analyzing."""
    body = _normalize_doc_text(text)
    keys: list[str] = []
    for line in body.splitlines():
        key = _section_heading_key(line)
        if key:
            keys.append(key)
    cv_keys = {
        key
        for key in keys
        if key in _CV_RESTATE_KEYS or key.startswith("skills")
    }
    copy_keys = {
        key
        for key in cv_keys
        if key not in {"summary", "professional summary", "contact"}
    }
    if copy_keys:
        return True
    if len(cv_keys) >= 2:
        return True
    return bool(_ANALYZE_PREAMBLE.search(body) and cv_keys)


def _heading_level(line: str) -> int | None:
    markdown = _MD_HEADING.match(line)
    if markdown:
        return len(markdown.group(1))
    if _PLAIN_HEADING.match(line.strip()):
        return 2
    return None


def _education_section_lines(lines: list[str]) -> list[str]:
    if not lines:
        return []
    level = _heading_level(lines[0]) or 2
    kept = [lines[0]]
    seen_content = False
    for line in lines[1:]:
        next_level = _heading_level(line)
        if next_level is not None and next_level <= level:
            break
        stripped = line.strip()
        if not stripped:
            kept.append(line)
            continue
        if next_level is not None or _EDU_LINE.search(stripped) or not seen_content:
            kept.append(line)
            seen_content = True
            continue
        break
    while kept and not kept[-1].strip():
        kept.pop()
    return kept


def extract_education_block(text: str) -> str:
    """Return the education section from a CV or draft, if present."""
    body = _normalize_doc_text(text)
    match = _EDU_HEADING.search(body)
    if not match:
        return ""
    lines = _education_section_lines(body[match.start() :].splitlines())
    return "\n".join(lines).strip()


def repair_draft_from_sources(draft: str, source_text: str) -> str:
    """Replace placeholder education in a draft with the source CV section."""
    education = extract_education_block(source_text)
    if not education:
        return draft
    body = _normalize_doc_text(draft)
    match = _EDU_HEADING.search(body)
    if not match:
        if has_template_placeholders(body):
            return f"{body.rstrip()}\n\n{education}\n"
        return body
    start = match.start()
    section = _education_section_lines(body[start:].splitlines())
    consumed = len("\n".join(section))
    end = start + consumed
    repaired = f"{body[:start].rstrip()}\n\n{education}\n\n{body[end:].lstrip()}"
    return repaired.strip() + "\n"


def retrieval_query_text(
    user_text: str,
    latest_assistant: str | None = None,
) -> str:
    """Enrich a thin follow-up query with the latest assistant draft."""
    query = (user_text or "").strip()
    draft = (latest_assistant or "").strip()
    if not draft:
        return query[:_MAX_EMBED_CHARS]
    if is_document_request(query) or is_referential_followup(query):
        combined = f"{query}\n{draft[:_DRAFT_QUERY_CHARS]}".strip()
        return combined[:_MAX_EMBED_CHARS]
    return query[:_MAX_EMBED_CHARS]


def collapse_repeated_education(text: str) -> str:
    """Keep the first education section when a model loops the same block."""
    body = _normalize_doc_text(text)
    matches = list(_EDU_HEADING.finditer(body))
    if len(matches) <= 1:
        return body
    first = matches[0]
    section = extract_education_block(body[first.start() :])
    if not section:
        return body
    prefix = body[: first.start()].rstrip()
    rest = body[first.start() + len(section) :]
    # Drop later copies of the same education heading and its following lines.
    cleaned_rest = rest
    while True:
        later = _EDU_HEADING.search(cleaned_rest)
        if not later:
            break
        later_section = extract_education_block(cleaned_rest[later.start() :])
        if not later_section:
            break
        cleaned_rest = (
            cleaned_rest[: later.start()]
            + cleaned_rest[later.start() + len(later_section) :]
        )
    suffix = cleaned_rest.strip()
    parts = [part for part in (prefix, section, suffix) if part]
    return "\n\n".join(parts).strip()


def _canonical_section_key(key: str) -> str:
    return "education" if key in _EDU_SECTION_KEYS else key


def _section_heading_key(line: str) -> str | None:
    raw = (line or "").strip()
    if not raw:
        return None
    raw = _LIST_PREFIX.sub("", raw).strip()
    markdown = _MD_SECTION.match(raw)
    bold = _BOLD_SECTION.match(raw)
    colon = _COLON_SECTION.match(raw)
    text = ""
    plain = _PLAIN_HEADING.match(raw)
    if markdown:
        text = markdown.group(1)
    elif bold:
        text = bold.group(1)
    elif colon:
        text = colon.group(1)
    elif plain:
        text = raw
    if not text:
        return None
    text = _LIST_PREFIX.sub("", text).strip().rstrip(":").strip()
    key = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
    return _canonical_section_key(key) if key else None


def has_repeated_sections(text: str) -> bool:
    """True when the same section heading appears more than once."""
    seen: set[str] = set()
    for line in _normalize_doc_text(text).splitlines():
        key = _section_heading_key(line)
        if not key:
            continue
        if key in seen:
            return True
        seen.add(key)
    return False


def collapse_repeated_sections(text: str) -> str:
    """Keep the first complete pass when a model restates earlier headings."""
    body = _normalize_doc_text(text)
    lines = body.splitlines()
    seen: set[str] = set()
    cut: int | None = None
    for index, line in enumerate(lines):
        key = _section_heading_key(line)
        if not key:
            continue
        if key in seen:
            cut = index
            break
        seen.add(key)
    if cut is None:
        return body
    prefix = _TRAILING_RULE.sub("", "\n".join(lines[:cut]).rstrip()).rstrip()
    return prefix or body


def collapse_restarted_document(text: str) -> str:
    """Keep the first complete CV when a model starts a second resume."""
    body = _normalize_doc_text(text)
    if not extract_education_block(body):
        return body
    cut: int | None = None
    h1s = list(_H1.finditer(body))
    for heading in h1s[1:]:
        if _RESTART_TITLE.match(heading.group(0).strip()):
            cut = heading.start()
            break
    if cut is None:
        education = _EDU_HEADING.search(body)
        later = _RESTART_TITLE.search(body, education.end() if education else 0)
        if later:
            cut = later.start()
    if cut is None:
        return body
    prefix = _TRAILING_RULE.sub("", body[:cut].rstrip()).rstrip()
    return prefix or body


def collapse_restarted_analysis(text: str) -> str:
    """Drop a second analysis pass that restates the same attached document."""
    body = _normalize_doc_text(text)
    findings = re.search(r"(?im)^(?:#{1,6}[ \t]+)?(?:\*\*)?findings\b", body)
    if findings:
        later = re.search(
            r"(?im)^(?:#{1,6}[ \t]+)?(?:\*\*)?analysis of attachments\b.*$",
            body[findings.end() :],
        )
        if later:
            cut = findings.end() + later.start()
            prefix = _TRAILING_RULE.sub("", body[:cut].rstrip()).rstrip()
            return prefix or body
    first = _ANALYSIS_RESTART.search(body)
    if not first:
        return body
    later_restart = _ANALYSIS_RESTART.search(body, first.end())
    if not later_restart:
        return body
    prefix = _TRAILING_RULE.sub("", body[: later_restart.start()].rstrip()).rstrip()
    return prefix or body


def sanitize_document_reply(text: str) -> str:
    """Drop markdown fences and trailing chat commentary from a document reply."""
    body = _normalize_doc_text(text).strip()
    fenced = _FENCE.match(body)
    if fenced:
        body = fenced.group(1).strip()
    elif body.startswith("```"):
        body = re.sub(r"^```(?:markdown|md)?\s*\n?", "", body, flags=re.I)
        body = re.sub(r"\n?```\s*$", "", body).strip()
    previous = None
    while body != previous:
        previous = body
        body = collapse_restarted_document(body)
        body = collapse_restarted_analysis(body)
        body = _TRAILER.sub("", body).strip()
        body = collapse_repeated_education(body)
        body = collapse_repeated_sections(body)
    return body
