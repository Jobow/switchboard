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
    """Local 2048/1024 packing must not shred 350-token retrieval chunks."""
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
        max_input_tokens=2048,
        max_completion_tokens=1024,
        recent_turns=8,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["docs_included"] == 3
    assert packed.explain["docs_truncated"] == 0
    assert joined.count("TAIL_MARKER") == 3
    assert "…[truncated]" not in joined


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
        max_input_tokens=2048,
        max_completion_tokens=1024,
        recent_turns=8,
    )
    last = packed.messages[-1]
    assert last["role"] == "user"
    assert "list out all the gaps" in last["content"]
    assert "job.pdf" in last["content"]
    assert "cv.pdf" in last["content"]
    user_turns = [m for m in packed.messages if m["role"] == "user"]
    assert user_turns[-1] is last
