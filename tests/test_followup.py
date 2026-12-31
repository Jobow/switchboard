from switchboard.context.followup import (
    has_repeated_sections,
    has_template_placeholders,
    is_document_request,
    extract_education_block,
    is_failed_document_stub,
    is_analysis_draft,
    is_referential_followup,
    is_analysis_request,
    is_source_restatement,
    needs_document_grounding,
    needs_source_coverage,
    repair_draft_from_sources,
    retrieval_query_text,
    sanitize_document_reply,
    should_pin_latest_draft,
)


def test_pdf_follow_up_is_referential() -> None:
    wrapped = (
        "Write a complete standalone Markdown document.\n\n"
        "User request:\nnow generate a pdf for this"
    )
    assert is_document_request(wrapped)
    assert is_referential_followup(wrapped)


def test_ordinary_gap_question_is_not_a_document_export() -> None:
    assert not is_document_request("list out all the gaps associated with this role")
    assert is_referential_followup("list out all the gaps associated with this role")


def test_placeholder_stub_is_a_failed_document() -> None:
    assert is_failed_document_stub("Final CV [Personal Contact]")
    assert not is_failed_document_stub(
        "EXPANDED_CV_MARKER Technical Delivery Manager " + ("role detail " * 40)
    )
    dated = (
        "# Resume\n\n## Experience\n"
        + ("Role detail and outcomes. " * 40)
        + "\n[01/07/2026 - Current]\n"
    )
    assert not is_failed_document_stub(dated)
    assert not has_template_placeholders(dated)


def test_template_placeholders_ignore_source_date_brackets() -> None:
    source = (
        "EDUCATION & TRAINING\n"
        "MSc Information Technology at University of Example\n"
        "University of Example [\u00a001/08/2020\u00a0-\u00a009/2022\u00a0]\n"
    )
    assert not has_template_placeholders(source)
    assert not has_template_placeholders("Application Manager [Current]")
    draft = (
        "### Education\n"
        "Bachelor of Science (BSc) - Computer Engineering\n"
        "University Name, Location\n"
        "[Graduation Date]\n"
    )
    assert has_template_placeholders(draft)


def test_repair_draft_education_from_source_cv() -> None:
    source = (
        "Name and roles\n"
        "EDUCATION & TRAINING\n"
        "MSc Information Technology Management at University of Example\n"
        "University of Example [ 01/08/2020 - 09/2022 ]\n"
        "BSc Computer Science\n"
        "Example College [ 01/08/2011 - 31/08/2015 ]\n"
    )
    draft = (
        "# Resume\n\n"
        "### Professional Experience\n"
        "Technical Delivery Manager, dated roles.\n\n"
        "### Education\n"
        "Bachelor of Science (BSc) - Computer Engineering\n"
        "University Name, Location\n"
        "[Graduation Date]\n\n"
        "### Certifications\n"
        "Azure Expert\n"
    )
    repaired = repair_draft_from_sources(draft, source)
    assert "University of Example" in repaired
    assert "Example College" in repaired
    assert "University Name" not in repaired
    assert "[Graduation Date]" not in repaired
    assert "Technical Delivery Manager, dated roles." in repaired
    assert "Azure Expert" in repaired
    assert not has_template_placeholders(repaired)

    trailing = (
        "# Resume\n\n"
        "### Education\n"
        "University Name, Location\n"
        "[Graduation Date]\n\n"
        "EXPANDED_CV_MARKER Technical Delivery Manager, dated roles.\n"
    )
    trailing_repaired = repair_draft_from_sources(trailing, source)
    assert "EXPANDED_CV_MARKER" in trailing_repaired
    assert "University of Example" in trailing_repaired
    assert "University Name" not in trailing_repaired

    crlf_source = source.replace("\n", "\r\n")
    crlf_repaired = repair_draft_from_sources(draft, crlf_source)
    assert "University of Example" in crlf_repaired
    assert "Example College" in crlf_repaired
    assert "University Name" not in crlf_repaired
    assert "[Graduation Date]" not in crlf_repaired


def test_cv_expand_needs_source_coverage() -> None:
    assert needs_source_coverage(
        "I need to emphasize and detail all my roles, so please expand on this cv"
    )
    assert needs_source_coverage(
        "Write a complete standalone Markdown document.\n\n"
        "User request:\nnow generate a pdf for this"
    )
    assert not needs_source_coverage("list out all the gaps associated with this role")
    assert needs_source_coverage("please refine this cv")
    assert needs_source_coverage("improve this resume")
    assert not is_analysis_request("please refine this cv")
    assert should_pin_latest_draft("please refine this cv")
    assert is_analysis_draft("### Findings\nStrengths and gaps.")
    assert not is_analysis_draft("# Alex Example\n\n## Education\nUniversity of Example")
    assert needs_document_grounding("analyze my cv")
    assert needs_document_grounding("look deeply into this cv")
    assert needs_document_grounding("Summarize the attached role.")
    assert needs_document_grounding(
        "please explain this",
        has_attachments=True,
    )
    assert not needs_document_grounding("Hello Switchboard")
    assert not is_document_request("analyze my cv")
    assert not is_document_request("write a review of this resume")
    assert is_document_request("write a resume for this role")
    assert is_analysis_request("analyze my cv")
    assert is_analysis_request("look deeply into this cv")
    assert is_analysis_request("Summarize the attached role.")
    assert is_analysis_request("write a review of this resume")
    assert is_analysis_request("write up an analysis of my cv")
    assert is_analysis_request("give me an analysis of my cv")
    assert not is_analysis_request("now generate a pdf for this")
    assert not is_analysis_request("Hello Switchboard")
    assert not should_pin_latest_draft("write a review of this resume")
    assert not should_pin_latest_draft("look deeply into this cv")
    assert not should_pin_latest_draft("analyze my cv")
    assert should_pin_latest_draft("now generate a pdf for this")
    restated = (
        "Certainly! Let's analyze your CV:\n\n"
        "Professional Experience:\n"
        "Example Org\n"
        "Platform lead.\n\n"
        "Education:\n"
        "University of Example\n"
    )
    assert is_source_restatement(restated)
    assert is_source_restatement(
        "Professional Experience:\nExample Org\n\nSkills & Languages:\nPython\n"
    )
    assert is_source_restatement(
        "### Findings\nDelivery experience.\n\nProfessional Experience:\nExample Org\n"
    )
    assert not is_source_restatement(
        "### Findings\nThe CV shows delivery experience.\n\n"
        "### Strengths\nClear roles.\n\n"
        "### Gaps\nFew metrics.\n"
    )
    assert is_source_restatement(
        "### Findings\nCertainly! Let's analyze your CV:\n\n"
        "Professional Experience:\nExample Org\n\n"
        "Education:\nUniversity of Example\n"
    )
    assert is_source_restatement(
        "### Findings\nDelivery experience.\n\n"
        "Professional Experience:\nExample Org\n\n"
        "Education:\nUniversity of Example\n\n"
        "### Strengths\nClear roles.\n\n"
        "### Gaps\nFew metrics.\n"
    )
    assert not is_source_restatement(
        "The attached policy asks staff to submit leave in writing."
    )
    assert should_pin_latest_draft(
        "I need to emphasize and detail all my roles, so please expand on this cv"
    )


def test_sanitize_collapses_numbered_markdown_section_restarts() -> None:
    raw = (
        "### Findings\nPlatform delivery experience.\n\n"
        "### Education & Training:\nUniversity of Example\n\n"
        "### Analysis of Attachments\n"
        "#### 1. Education & Training:\nUniversity of Example again.\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert cleaned.count("University of Example") == 1
    assert "Analysis of Attachments" not in cleaned
    assert has_repeated_sections(raw)
    assert not has_repeated_sections(cleaned)


def test_sanitize_document_reply_strips_fences_and_trailer() -> None:
    raw = (
        "```markdown\n# Resume\n\nEducation stays.\n```\n\n"
        "This document is a complete standalone resume for the user."
    )
    cleaned = sanitize_document_reply(raw)
    assert cleaned.startswith("# Resume")
    assert "```" not in cleaned
    assert "complete standalone resume" not in cleaned.lower()


def test_sanitize_document_reply_collapses_repeated_education() -> None:
    block = (
        "EDUCATION & TRAINING\n"
        "MSc Information Technology at University of Example\n"
        "BSc Computer Science, Example College\n"
    )
    raw = "# Resume\n\n## Experience\nPlatform lead.\n\n" + block + "\n" + block + "\n" + block
    cleaned = sanitize_document_reply(raw)
    assert cleaned.count("University of Example") == 1
    assert cleaned.count("EDUCATION & TRAINING") == 1
    assert "Platform lead." in cleaned


def test_sanitize_document_reply_keeps_first_complete_cv() -> None:
    raw = (
        "# Alex Example\n\n"
        "### Professional Experience\n"
        "Technical Delivery Manager with dated platform roles.\n\n"
        "### EDUCATION & TRAINING\n"
        "MSc Information Technology Management at University of Example\n"
        "University of Example [ 01/08/2020 - 09/2022 ]\n"
        "BSc Computer Science\n"
        "Example College [ 01/08/2011 - 31/08/2015 ]\n\n"
        "### SKILLS\n"
        "Power BI, Azure Data Factory, Kubernetes, MariaDB, Python\n\n"
        "---\n\n"
        "# Alex Example Resume\n\n"
        "## Contact Information\n"
        "- **Name:** Alex Example\n"
        "- **Email:** example@email.com\n\n"
        "## Summary\n"
        "Invented second draft.\n\n"
        "---\n\n"
        "# Alex Example Resume (PDF)\n"
        "This is a PDF version of the resume. To download it:\n"
        "1. Open this document.\n"
        "2. Click on \"File\" in your browser's menu bar.\n"
        "Please note that PDF files may not preserve all formatting from Markdown documents.\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert cleaned.startswith("# Alex Example")
    assert "University of Example" in cleaned
    assert "Example College" in cleaned
    assert "Power BI" in cleaned
    assert "Alex Example Resume" not in cleaned
    assert "This is a PDF version" not in cleaned
    assert "To download it" not in cleaned
    assert "Invented second draft" not in cleaned
    assert "example@email.com" not in cleaned


def test_sanitize_document_reply_keeps_h1_analysis_sections() -> None:
    raw = (
        "# CV Analysis\n"
        "Some intro.\n\n"
        "# Education\n"
        "MSc at University of Example\n\n"
        "# Skills\n"
        "Power BI\n\n"
        "# Skills\n"
        "Power BI again\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert "University of Example" in cleaned
    assert "Power BI" in cleaned
    assert "# Education" in cleaned
    assert "# Skills" in cleaned
    assert "Power BI again" not in cleaned
    assert not has_repeated_sections(cleaned)


def test_extract_education_block_reads_bold_colon_heading() -> None:
    source = (
        "**Education & Training:**\n"
        "MSc Information Technology at University of Example\n"
        "BSc Computer Science, Example College\n"
    )
    block = extract_education_block(source)
    assert "University of Example" in block
    assert "Example College" in block


def test_sanitize_document_reply_collapses_all_caps_section_loop() -> None:
    raw = (
        "EDUCATION & TRAINING\n"
        "MSc at University of Example\n"
        "SKILLS\n"
        "Power BI, Kubernetes\n"
        "EDUCATION & TRAINING\n"
        "MSc at University of Example\n"
        "SKILLS\n"
        "Power BI again\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert "University of Example" in cleaned
    assert "Power BI, Kubernetes" in cleaned
    assert cleaned.count("SKILLS") == 1
    assert "Power BI again" not in cleaned
    assert not has_repeated_sections(cleaned)


def test_sanitize_document_reply_collapses_looped_cv_analysis() -> None:
    raw = (
        "### CV Analysis\n\n"
        "#### Summary\n"
        "Technical Delivery Manager with dated platform roles.\n\n"
        "**Work Experience**\n"
        "Platform lead at Example Org.\n\n"
        "**Education & Training:**\n"
        "MSc Information Technology Management at University of Example\n"
        "BSc Computer Science, Example College\n\n"
        "#### Skills\n"
        "Power BI, Kubernetes, MariaDB\n\n"
        "**Language Skills**\n"
        "English C2\n\n"
        "### Summary\n"
        "Repeated summary of the same CV.\n\n"
        "**Key Skills:**\n"
        "Power BI again\n\n"
        "### Contact Information\n"
        "example@email.com\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert "University of Example" in cleaned
    assert "Example College" in cleaned
    assert "Platform lead at Example Org." in cleaned
    assert "#### Summary" in cleaned
    assert "\n### Summary\n" not in f"\n{cleaned}\n"
    assert "Repeated summary of the same CV." not in cleaned
    assert "Power BI again" not in cleaned
    assert "example@email.com" not in cleaned
    assert not has_repeated_sections(cleaned)
    assert has_repeated_sections(raw)


def test_sanitize_document_reply_collapses_looped_policy_document() -> None:
    raw = (
        "# Leave Policy\n\n"
        "## Requirements\n"
        "Submit leave in writing at least five days ahead.\n\n"
        "## Responsibilities\n"
        "Managers approve or decline within two working days.\n\n"
        "## Requirements\n"
        "Repeated requirement block.\n\n"
        "## Responsibilities\n"
        "Repeated responsibility block.\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert "Submit leave in writing" in cleaned
    assert "Managers approve or decline" in cleaned
    assert cleaned.count("## Requirements") == 1
    assert cleaned.count("## Responsibilities") == 1
    assert "Repeated requirement block." not in cleaned
    assert "Repeated responsibility block." not in cleaned
    assert not has_repeated_sections(cleaned)


def test_sanitize_document_reply_collapses_education_aliases_and_list_headings() -> None:
    raw = (
        "Alex Example has a platform engineering background.\n\n"
        "Education:\n"
        "- MSc Information Technology Management at University of Example\n"
        "- BSc Computer Science at Example College\n\n"
        "In summary:\n"
        "**Skills:**\n"
        "Power BI, Kubernetes, MariaDB\n\n"
        "**Education & Training:**\n"
        "- MSc Information Technology Management at University of Example\n"
        "- BSc Computer Science at Example College\n\n"
        "---\n\n"
        "**To summarize:**\n"
        "- **Skills:**\n"
        "    * Power BI\n"
        "- **Education & Training:**\n"
        "    - Master's at University of Example\n"
    )
    cleaned = sanitize_document_reply(raw)
    assert "University of Example" in cleaned
    assert "Example College" in cleaned
    assert "Power BI, Kubernetes, MariaDB" in cleaned
    assert cleaned.count("University of Example") == 1
    assert "Master's at University of Example" not in cleaned
    assert not has_repeated_sections(cleaned)
    assert has_repeated_sections(raw)


def test_retrieval_query_uses_latest_draft_for_pdf_follow_up() -> None:
    query = retrieval_query_text(
        "now generate a pdf for this",
        latest_assistant="EXPANDED_CV_MARKER Technical Delivery Manager",
    )
    assert "EXPANDED_CV_MARKER" in query
    assert "generate a pdf" in query
