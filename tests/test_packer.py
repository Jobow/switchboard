from switchboard.context.packer import (
    ContextPack,
    DocumentSnippet,
    effective_input_budget,
    pack_context,
)
from switchboard.context.tokens import estimate_tokens


def test_pack_reserves_reply_and_keeps_system() -> None:
    messages = [
        {"role": "system", "content": "Be helpful."},
        {"role": "user", "content": "Hi"},
        {"role": "assistant", "content": "Hello"},
        {"role": "user", "content": "What is 2+2?"},
    ]
    packed = pack_context(
        messages,
        docs=[],
        summary=None,
        max_input_tokens=200,
        max_completion_tokens=50,
        recent_turns=10,
    )
    assert isinstance(packed, ContextPack)
    assert packed.messages[0]["role"] == "system"
    assert packed.messages[-1]["content"] == "What is 2+2?"
    assert packed.explain["tokens_used"] <= packed.explain["budget"]


def test_pack_drops_oldest_turns_when_over_budget() -> None:
    history = []
    for i in range(20):
        history.append({"role": "user", "content": f"question {i} " + ("x" * 80)})
        history.append({"role": "assistant", "content": f"answer {i} " + ("y" * 80)})
    packed = pack_context(
        history,
        docs=[],
        summary="Earlier we discussed numbers.",
        max_input_tokens=120,
        max_completion_tokens=20,
        recent_turns=20,
    )
    assert packed.explain["dropped_turns"] > 0
    assert any("question 19" in m["content"] for m in packed.messages)


def test_pack_includes_retrieved_docs_within_budget() -> None:
    messages = [{"role": "user", "content": "Explain the helper"}]
    docs = [
        DocumentSnippet(
            attachment_id="a1",
            filename="helpers.py",
            text="def helper():\n    return 1\n" + ("# note\n" * 20),
            token_estimate=estimate_tokens("def helper():\n    return 1\n"),
        )
    ]
    packed = pack_context(
        messages,
        docs=docs,
        summary=None,
        max_input_tokens=400,
        max_completion_tokens=32,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "helpers.py" in joined
    assert "def helper" in joined
    assert "already included" in joined.lower()
    assert packed.explain["docs_included"] >= 1


def test_pack_prefers_docs_over_older_turns_on_tight_budget() -> None:
    history = []
    for i in range(12):
        history.append({"role": "user", "content": f"chat {i} " + ("x" * 120)})
        history.append({"role": "assistant", "content": f"ok {i} " + ("y" * 120)})
    history.append({"role": "user", "content": "Use my CV and rewrite it"})
    docs = [
        DocumentSnippet(
            attachment_id="cv",
            filename="cv.pdf",
            text="Jane Doe\nSenior Platform Engineer\nKubernetes, MariaDB, Python\n",
            token_estimate=40,
        )
    ]
    packed = pack_context(
        history,
        docs=docs,
        summary="Earlier we talked about Docker vs K3s.",
        max_input_tokens=700,
        max_completion_tokens=100,
        recent_turns=20,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "cv.pdf" in joined
    assert "Kubernetes" in joined
    assert "Use my CV" in joined
    assert packed.explain["docs_included"] >= 1


def test_effective_input_budget_caps_oversized_reply_reservation() -> None:
    """High max_completion must not shrink input to a useless slice."""
    budget, reserved = effective_input_budget(1536, 1024)
    assert budget >= int(1536 * 0.65)
    assert reserved <= int(1536 * 0.35)
    assert budget + reserved == 1536


def test_document_length_reply_keeps_2048_on_local_window() -> None:
    """A 2048 document request should keep 2048 reply tokens on the 4096 window."""
    budget, reserved = effective_input_budget(4096, 2048, document_reply=True)
    assert reserved == 2048
    assert budget == 2048
    assert budget + reserved == 4096


def test_analysis_length_reply_keeps_source_budget_on_local_window() -> None:
    """A long analysis reply must leave room for the attached source files."""
    budget, reserved = effective_input_budget(4096, 2048, document_reply=False)
    assert reserved <= int(4096 * 0.35)
    assert budget >= int(4096 * 0.65)
    assert budget + reserved == 4096


def test_ordinary_chat_reply_keeps_packed_share() -> None:
    """Ordinary Medium chat still respects the 0.35 local reply share."""
    budget, reserved = effective_input_budget(4096, 512)
    assert reserved <= int(4096 * 0.35)
    assert reserved == 512
    assert budget + reserved == 4096


def test_pack_drops_doc_clarifying_assistant_when_docs_present() -> None:
    """Prior 'please specify CV sections' turns must not steer a rewrite."""
    messages = [
        {"role": "system", "content": "Be helpful."},
        {"role": "user", "content": "here is the cv to review"},
        {
            "role": "assistant",
            "content": (
                "Certainly! Please review the sections of your CV that you "
                "would like to include or adjust for the Application Manager role."
            ),
        },
        {"role": "user", "content": "align my experience to the role"},
    ]
    docs = [
        DocumentSnippet(
            attachment_id="cv",
            filename="job_isabai_cv.pdf",
            text="Isabai — Application platforms, MariaDB, Kubernetes, Python.",
        )
    ]
    packed = pack_context(
        messages,
        docs=docs,
        summary=None,
        max_input_tokens=1536,
        max_completion_tokens=512,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "Please review the sections" not in joined
    assert "align my experience" in joined
    assert "job_isabai_cv.pdf" in joined
    assert packed.explain["clarifying_dropped"] >= 1
    assert packed.explain["docs_included"] >= 1


def test_pack_with_large_completion_still_fits_docs() -> None:
    messages = [{"role": "user", "content": "Rewrite my CV for Application Manager"}]
    docs = [
        DocumentSnippet(
            attachment_id="cv",
            filename="cv.pdf",
            text=(
                "Experience: Platform engineer 2019-2024. "
                "Led Kubernetes migrations, MariaDB HA, on-call. "
                "Managed data platform SLAs for 40 services."
            ),
        )
    ]
    packed = pack_context(
        messages,
        docs=docs,
        summary="User wants a CV rewrite.",
        max_input_tokens=1536,
        max_completion_tokens=1024,
        recent_turns=12,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["budget"] >= 900
    assert "cv.pdf" in joined
    assert packed.explain["docs_included"] >= 1
    assert any(
        "already provided" in m["content"].lower()
        or "retrieved document" in m["content"].lower()
        for m in packed.messages
        if m["role"] == "system"
    ) or "Retrieved document context" in joined


def test_pack_keeps_retrieved_chunks_intact_for_local_window() -> None:
    """A long gap question keeps source room and intact chunks that fit."""
    chunk = ("Must-have Power BI Databricks ETL. " * 40) + "TAIL_MARKER"
    docs = [
        DocumentSnippet(
            attachment_id=f"d{i}",
            filename=f"doc-{i}.pdf",
            text=chunk,
            token_estimate=estimate_tokens(chunk),
        )
        for i in range(3)
    ]
    packed = pack_context(
        [{"role": "user", "content": "list out all the gaps associated with this role"}],
        docs=docs,
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["reply_reserved"] <= int(4096 * 0.35)
    assert packed.explain["budget"] >= int(4096 * 0.65)
    assert packed.explain["docs_included"] >= 2
    assert joined.count("TAIL_MARKER") >= 2


def test_pack_puts_docs_in_the_latest_user_turn() -> None:
    packed = pack_context(
        [
            {"role": "user", "content": "what do you think about this job"},
            {"role": "assistant", "content": "It is a data platform role."},
            {"role": "user", "content": "list out all the gaps associated with this role"},
        ],
        docs=[
            DocumentSnippet(
                attachment_id="job",
                filename="job.pdf",
                text="Must-have: SAP BusinessObjects, Power BI, Databricks.",
            ),
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="Experience with Power BI and Azure Data Factory.",
            ),
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=8,
    )
    last = packed.messages[-1]
    assert last["role"] == "user"
    assert "list out all the gaps" in last["content"]
    assert "job.pdf" in last["content"]
    assert "cv.pdf" in last["content"]
    user_turns = [m for m in packed.messages if m["role"] == "user"]
    assert user_turns[-1] is last


def test_pack_pins_latest_assistant_draft_before_docs_on_pdf_follow_up() -> None:
    """'Generate a PDF for this' must keep the expanded CV, not only source chunks."""
    expanded = (
        "EXPANDED_CV_MARKER\n"
        "Technical Delivery Manager, MSF Shared IT Services.\n"
        + ("Role detail and outcomes. " * 80)
    )
    history = [
        {"role": "user", "content": "what do you think about this job"},
        {"role": "assistant", "content": "It is a data platform role. " + ("x" * 200)},
        {"role": "user", "content": "Now here is my cv"},
        {"role": "assistant", "content": "The CV shows platform experience. " + ("y" * 200)},
        {"role": "user", "content": "list out all the gaps associated with this role"},
        {"role": "assistant", "content": "Gaps include Databricks. " + ("z" * 200)},
        {"role": "user", "content": "get me the final cv in pdf"},
        {
            "role": "assistant",
            "content": "FAILED_STUB_MARKER Final CV - Isabai [Personal Contact]",
        },
        {
            "role": "user",
            "content": "I need to emphasize and detail all my roles, so please expand on this cv",
        },
        {"role": "assistant", "content": expanded},
        {
            "role": "user",
            "content": (
                "Write a complete standalone Markdown document.\n\n"
                "User request:\nnow generate a pdf for this"
            ),
        },
    ]
    chunk = ("Must-have Power BI Databricks ETL. " * 40) + "TAIL_MARKER"
    docs = [
        DocumentSnippet(
            attachment_id=f"d{i}",
            filename=f"doc-{i}.pdf",
            text=chunk,
            token_estimate=estimate_tokens(chunk),
        )
        for i in range(4)
    ]
    packed = pack_context(
        history,
        docs=docs,
        summary=(
            "user: get me the final cv in pdf | assistant: FAILED_STUB_MARKER "
            "Final CV [Personal Contact] | user: expand on this cv"
        ),
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "EXPANDED_CV_MARKER" in joined
    assert "now generate a pdf for this" in joined
    assert packed.explain["draft_pinned"] is True
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    assert assistant_turns
    assert "EXPANDED_CV_MARKER" in assistant_turns[-1]["content"]


def test_pack_skips_failed_stub_and_pins_prior_cv_draft() -> None:
    """A later placeholder stub must not replace the expanded CV on retry."""
    expanded = (
        "EXPANDED_CV_MARKER\n"
        "Technical Delivery Manager, Shared IT Services.\n"
        + ("Role detail and outcomes. " * 80)
    )
    packed = pack_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {"role": "assistant", "content": expanded},
            {"role": "user", "content": "now generate a pdf for this"},
            {
                "role": "assistant",
                "content": "FAILED_STUB_MARKER Final CV [Personal Contact]",
            },
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="CV_SECTION_0 platform engineer",
            )
        ],
        summary="assistant: FAILED_STUB_MARKER Final CV [Personal Contact]",
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    assert packed.explain["draft_pinned"] is True
    assert assistant_turns
    assert "EXPANDED_CV_MARKER" in assistant_turns[-1]["content"]
    assert "FAILED_STUB_MARKER" not in assistant_turns[-1]["content"]


def test_pack_repairs_placeholder_education_in_latest_pdf_draft() -> None:
    """A long PDF draft with template education must not be copied as-is."""
    failed_pdf = (
        "# Resume\n\n"
        "EXPANDED_CV_MARKER Technical Delivery Manager, dated roles.\n"
        + ("Role detail and outcomes. " * 40)
        + "\n### Education\n"
        "Bachelor of Science (BSc) - Computer Engineering\n"
        "University Name, Location\n"
        "[Graduation Date]\n"
    )
    packed = pack_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {"role": "assistant", "content": failed_pdf},
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text=(
                    "CV_SECTION_0 platform engineer\n"
                    "EDUCATION & TRAINING\n"
                    "MSc Information Technology at University of Example\n"
                    "University of Example [ 01/08/2020 - 09/2022 ]\n"
                    "BSc Computer Science\n"
                    "Example College [ 01/08/2011 - 31/08/2015 ]\n"
                ),
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["draft_pinned"] is True
    assert assistant_turns
    assert "EXPANDED_CV_MARKER" in assistant_turns[-1]["content"]
    assert "University of Example" in assistant_turns[-1]["content"]
    assert "University Name" not in assistant_turns[-1]["content"]
    assert "[Graduation Date]" not in assistant_turns[-1]["content"]
    assert "University of Example" in joined
    assert "Source education" not in joined


def test_pack_repairs_placeholder_education_from_crlf_cv_source() -> None:
    """Windows CV uploads keep CRLF; packing must still replace template education."""
    failed_pdf = (
        "# Resume\n\n"
        "EXPANDED_CV_MARKER Technical Delivery Manager, dated roles.\n"
        + ("Role detail and outcomes. " * 40)
        + "\n### Education\n"
        "Bachelor of Science (BSc) - Computer Engineering\n"
        "University Name, Location\n"
        "[Graduation Date]\n"
    )
    packed = pack_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {"role": "assistant", "content": failed_pdf},
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text=(
                    "CV_SECTION_0 platform engineer\r\n"
                    "EDUCATION & TRAINING\r\n"
                    "MSc Information Technology at University of Example\r\n"
                    "University of Example [ 01/08/2020 - 09/2022 ]\r\n"
                    "BSc Computer Science\r\n"
                    "Example College [ 01/08/2011 - 31/08/2015 ]\r\n"
                ),
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    assert packed.explain["draft_pinned"] is True
    assert assistant_turns
    assert "University of Example" in assistant_turns[-1]["content"]
    assert "Example College" in assistant_turns[-1]["content"]
    assert "University Name" not in assistant_turns[-1]["content"]
    assert "[Graduation Date]" not in assistant_turns[-1]["content"]


def test_pack_keeps_repaired_education_when_pinned_draft_is_truncated() -> None:
    """Budget trimming must slice the repaired draft, not the placeholder original."""
    failed_pdf = (
        "### Education\n"
        "University Name, Location\n"
        "[Graduation Date]\n\n"
        "### Experience\n"
        "EXPANDED_CV_MARKER\n"
        + ("Role detail and outcomes. " * 160)
    )
    packed = pack_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {"role": "assistant", "content": failed_pdf},
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text=(
                    "EDUCATION & TRAINING\n"
                    "MSc Information Technology at University of Example\n"
                    "BSc Computer Science, Example College\n"
                ),
            )
        ],
        summary=None,
        max_input_tokens=700,
        max_completion_tokens=180,
        recent_turns=8,
    )
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    assert packed.explain["draft_pinned"] is True
    assert assistant_turns
    pinned = assistant_turns[-1]["content"]
    assert "University of Example" in pinned
    assert "University Name" not in pinned
    assert "[Graduation Date]" not in pinned
    assert "[truncated]" in pinned


def test_pack_keeps_education_tail_when_long_draft_is_pinned() -> None:
    """A long pinned draft must not crowd out the source CV education tail."""
    draft = "EXPANDED_CV_MARKER " + ("Role detail and outcomes. " * 400)
    start = "CV_SECTION_0 platform engineer " + ("experience block " * 200)
    tail = (
        "EDUCATION_TAIL_MARKER MSc University of Example "
        "BSc Example College " + ("degree detail " * 40)
    )
    packed = pack_context(
        [
            {"role": "system", "content": "You are helpful."},
            {"role": "user", "content": "please expand on this cv"},
            {"role": "assistant", "content": draft},
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text=start,
                token_estimate=estimate_tokens(start),
            ),
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text=tail,
                token_estimate=estimate_tokens(tail),
            ),
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["draft_pinned"] is True
    assert "CV_SECTION_0" in joined
    assert "EDUCATION_TAIL_MARKER" in joined
    assert "University of Example" in joined


def test_pack_analysis_does_not_pin_prior_cv_rewrite() -> None:
    """Looking into a CV should use the source file, not pin the last rewrite."""
    rewrite = (
        "# CV Analysis\nREWRITE_MARKER Technical Delivery Manager.\n"
        + ("Role detail and outcomes. " * 80)
    )
    packed = pack_context(
        [
            {"role": "user", "content": "analyze my cv"},
            {"role": "assistant", "content": rewrite},
            {"role": "user", "content": "look deeply into this cv"},
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="CV_SECTION_0 EDUCATION_TAIL_MARKER University of Example",
                token_estimate=20,
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=2048,
        recent_turns=12,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["draft_pinned"] is False
    assert packed.explain["budget"] > 2048
    assert "EDUCATION_TAIL_MARKER" in joined
    assert "Do not rewrite" in joined
    assert "do not restate" in joined.lower()
    assert "section by section" in joined.lower()
    assert "findings" in joined.lower()
    assert "standalone Markdown document" not in joined
    last = packed.messages[-1]["content"]
    query_at = last.index("look deeply into this cv")
    format_at = last.lower().rindex("do not copy the file's section headings")
    assert query_at < format_at


def test_pack_cv_expand_keeps_rewrite_hint() -> None:
    """Expanding a CV must not be told to avoid rewriting the file."""
    packed = pack_context(
        [
            {
                "role": "user",
                "content": (
                    "I need to emphasize and detail all my roles, "
                    "so please expand on this cv"
                ),
            }
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="CV_SECTION_0 EDUCATION_TAIL_MARKER University of Example",
                token_estimate=20,
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=512,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "Do not rewrite" not in joined
    assert "rewrite" in joined.lower()
    assert packed.explain["draft_pinned"] is False


def test_pack_cv_refine_keeps_rewrite_hint() -> None:
    """Refining a CV must rewrite from the source, not return analysis findings."""
    packed = pack_context(
        [{"role": "user", "content": "please refine this cv"}],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="CV_SECTION_0 EDUCATION_TAIL_MARKER University of Example",
                token_estimate=20,
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=512,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "Do not rewrite" not in joined
    assert "rewrite" in joined.lower()
    assert "findings-only" in joined.lower()
    assert "EDUCATION_TAIL_MARKER" in joined
    assert packed.explain["draft_pinned"] is False


def test_pack_refine_after_analysis_does_not_pin_findings() -> None:
    """Refining a CV after analysis must rewrite from the source, not the findings."""
    analysis = (
        "### Findings\nANALYSIS_MARKER strengths and gaps.\n"
        "### Strengths\nBroad platform experience.\n"
        "### Gaps\nEducation needs clearer dates."
    )
    packed = pack_context(
        [
            {"role": "user", "content": "analyze my cv"},
            {"role": "assistant", "content": analysis},
            {"role": "user", "content": "please refine this cv"},
        ],
        docs=[
            DocumentSnippet(
                attachment_id="cv",
                filename="cv.pdf",
                text="CV_SECTION_0 EDUCATION_TAIL_MARKER University of Example",
                token_estimate=20,
            )
        ],
        summary=None,
        max_input_tokens=4096,
        max_completion_tokens=512,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["draft_pinned"] is False
    assert "ANALYSIS_MARKER" not in joined or packed.explain["draft_pinned"] is False
    assert "EDUCATION_TAIL_MARKER" in joined
    assert "Do not rewrite" not in joined
    assert "findings-only" in joined.lower()
