import httpx

from switchboard.config import load_config
from switchboard.context.assemble import assemble_route_context, prepare_document_chunks
from switchboard.directory import TeamDirectory
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def test_prepare_document_chunks_without_ollama_still_chunks() -> None:
    config = load_config(SWITCHBOARD_TOML)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="down")

    client = httpx.Client(transport=httpx.MockTransport(handler))
    body = "\n".join(f"line {i} content about routers" for i in range(80))
    chunks = prepare_document_chunks(client, config=config, content=body)
    assert len(chunks) >= 1
    assert all("text" in row for row in chunks)


def test_assemble_retrieves_attachment_chunks() -> None:
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("ctxuser", "Password1!")
    thread = directory.create_thread(user.id, "docs")
    attachment = directory.add_attachment(
        user.id,
        thread.id,
        filename="helpers.py",
        excerpt="def helper",
        content_text="def helper():\n    return 42\n",
        chunks=[
            {
                "id": "chunk-1",
                "chunk_index": 0,
                "text": "def helper():\n    return 42\n",
                "token_estimate": 10,
                "embedding": [1.0, 0.0],
            }
        ],
    )
    assert attachment is not None

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[1.0, 0.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "Explain helper"}],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=[attachment.id],
        max_completion_tokens=64,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "helpers.py" in joined
    assert "def helper" in joined
    assert packed.explain["docs_included"] >= 1


def test_assemble_uses_all_thread_docs_without_attachment_ids() -> None:
    """Follow-up turns must still retrieve thread documents."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("followup", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Senior engineer",
        content_text="Senior engineer with Kubernetes experience.",
        chunks=[
            {
                "id": "c1",
                "chunk_index": 0,
                "text": "Senior engineer with Kubernetes experience.",
                "token_estimate": 8,
                "embedding": [0.0, 1.0],
            }
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "You already have my CV — rewrite it."}],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=64,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "cv.pdf" in joined
    assert "Kubernetes" in joined
    assert packed.explain["docs_included"] >= 1


def test_assemble_reindexes_zero_chunk_attachments() -> None:
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("reindex", "Password1!")
    thread = directory.create_thread(user.id, "docs")
    row = directory.add_attachment(
        user.id,
        thread.id,
        filename="notes.txt",
        excerpt="alpha beta gamma",
        content_text="alpha beta gamma delta epsilon zeta",
        chunks=[],
    )
    assert row is not None
    assert row.chunk_count == 0

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[1.0, 0.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "Summarize notes"}],
        target="cloud",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=64,
    )
    chunks = directory.list_chunks_for_attachments(user.id, thread.id)
    assert chunks is not None and len(chunks) >= 1
    assert packed.explain["docs_included"] >= 1


def test_assemble_keeps_job_and_cv_for_gap_follow_up() -> None:
    """Follow-up gap questions must still see the job file, not only the CV."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("gaps", "Password1!")
    thread = directory.create_thread(user.id, "role")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="ITIL",
        content_text="ITIL ICT4D working group and NRC coordinator.",
        chunks=[
            {
                "id": f"cv{i}",
                "chunk_index": i,
                "text": f"ITIL ICT4D working group and NRC coordinator {i}.",
                "token_estimate": 12,
                "embedding": [0.0, 1.0],
            }
            for i in range(5)
        ],
    )
    directory.add_attachment(
        user.id,
        thread.id,
        filename="job.pdf",
        excerpt="Application Manager",
        content_text="Must-have Application Manager on Power BI and Databricks.",
        chunks=[
            {
                "id": "job1",
                "chunk_index": 0,
                "text": "Must-have Application Manager on Power BI and Databricks.",
                "token_estimate": 12,
                "embedding": [0.8, 0.2],
            }
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "list out all the gaps associated with this role"}],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=2048,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "cv.pdf" in joined
    assert "job.pdf" in joined
    assert "Power BI" in joined
    assert packed.explain["docs_included"] >= 2


def test_assemble_cv_analysis_includes_education_tail_chunk() -> None:
    """Analyzing an attached CV must retrieve the last source chunk."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("cvanalyze", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Name",
        content_text="CV source",
        chunks=[
            {
                "id": f"cv{i}",
                "chunk_index": i,
                "text": (
                    f"CV_SECTION_{i} experience block {i}"
                    if i < 9
                    else "CV_SECTION_9 EDUCATION_TAIL_MARKER University of Example"
                ),
                "token_estimate": 10,
                "embedding": [0.0, 1.0] if i >= 6 else [1.0, 0.0],
            }
            for i in range(10)
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "analyze my cv"}],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=512,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "CV_SECTION_0" in joined
    assert "EDUCATION_TAIL_MARKER" in joined
    assert packed.explain["docs_included"] >= 6
    assert "Do not rewrite" in joined
    assert "do not restate" in joined.lower()
    assert "section by section" in joined.lower()


def test_assemble_cv_refine_keeps_rewrite_hint() -> None:
    """A refine request must rewrite from the attached CV, not analyze it."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("cvrefine", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Example CV",
        content_text=(
            "Alex Example\nPlatform engineer\n"
            "EDUCATION & TRAINING\nUniversity of Example\n"
        ),
        chunks=[
            {
                "id": "chunk-0",
                "chunk_index": 0,
                "text": "Alex Example\nPlatform engineer",
                "token_estimate": 8,
                "embedding": [1.0, 0.0],
            },
            {
                "id": "chunk-1",
                "chunk_index": 1,
                "text": "EDUCATION & TRAINING\nUniversity of Example",
                "token_estimate": 8,
                "embedding": [0.0, 1.0],
            },
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[1.0, 0.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [{"role": "user", "content": "please refine this cv"}],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=512,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "University of Example" in joined
    assert "Do not rewrite" not in joined
    assert "rewrite" in joined.lower()


def test_assemble_pdf_follow_up_keeps_latest_cv_draft_and_early_chunks() -> None:
    """Exporting 'this' CV must keep the last rewrite and the start of the source CV."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("pdffollow", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Name and permit",
        content_text="CV source",
        chunks=[
            {
                "id": f"cv{i}",
                "chunk_index": i,
                "text": (
                    f"CV_SECTION_{i} experience block {i}"
                    if i < 9
                    else "CV_SECTION_9 EDUCATION_TAIL_MARKER University of Example"
                ),
                "token_estimate": 10,
                "embedding": [0.0, 1.0] if i >= 6 else [1.0, 0.0],
            }
            for i in range(10)
        ],
    )
    directory.update_thread_summary(
        user.id,
        thread.id,
        summary_text="assistant: FAILED_STUB_MARKER Final CV [Personal Contact]",
        summary_up_to_seq=8,
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {
                "role": "assistant",
                "content": "EXPANDED_CV_MARKER Technical Delivery Manager with dated roles.",
            },
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=2048,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "EXPANDED_CV_MARKER" in joined
    assert "CV_SECTION_0" in joined
    assert "EDUCATION_TAIL_MARKER" in joined
    assert packed.explain["draft_pinned"] is True


def test_assemble_cv_expand_includes_education_tail_chunk() -> None:
    """Expanding a CV must still retrieve the last source chunk, where education lives."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("cvexpand", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Name",
        content_text="CV source",
        chunks=[
            {
                "id": f"cv{i}",
                "chunk_index": i,
                "text": (
                    f"CV_SECTION_{i} experience block {i}"
                    if i < 9
                    else "CV_SECTION_9 EDUCATION_TAIL_MARKER University of Example"
                ),
                "token_estimate": 10,
                "embedding": [0.0, 1.0] if i >= 6 else [1.0, 0.0],
            }
            for i in range(10)
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [
            {"role": "user", "content": "Now here is my cv"},
            {"role": "assistant", "content": "The CV shows platform experience."},
            {
                "role": "user",
                "content": "I need to emphasize and detail all my roles, so please expand on this cv",
            },
        ],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=2048,
    )
    joined = "\n".join(m["content"] for m in packed.messages)
    assert "EDUCATION_TAIL_MARKER" in joined
    assert "expand on this cv" in joined


def test_assemble_pdf_retry_repairs_placeholder_education_from_source() -> None:
    """Retrying a PDF after a placeholder draft must restore source education."""
    config = load_config(SWITCHBOARD_TOML)
    directory = TeamDirectory()
    user, _ = directory.create_user("pdfretry", "Password1!")
    thread = directory.create_thread(user.id, "cv")
    directory.add_attachment(
        user.id,
        thread.id,
        filename="cv.pdf",
        excerpt="Name",
        content_text="CV source",
        chunks=[
            {
                "id": f"cv{i}",
                "chunk_index": i,
                "text": (
                    f"CV_SECTION_{i} experience block {i}"
                    if i < 9
                    else (
                        "EDUCATION & TRAINING\n"
                        "EDUCATION_TAIL_MARKER MSc at University of Example\n"
                        "BSc Computer Science, Example College"
                    )
                ),
                "token_estimate": 10,
                "embedding": [0.0, 1.0] if i >= 6 else [1.0, 0.0],
            }
            for i in range(10)
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/api/embed"):
            return httpx.Response(200, json={"embeddings": [[0.0, 1.0]]})
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    packed = assemble_route_context(
        [
            {"role": "user", "content": "please expand on this cv"},
            {
                "role": "assistant",
                "content": (
                    "EXPANDED_CV_MARKER Technical Delivery Manager.\n"
                    + ("Role detail and outcomes. " * 40)
                    + "\n### Education\n"
                    "Bachelor of Science (BSc) - Computer Engineering\n"
                    "University Name, Location\n"
                    "[Graduation Date]\n"
                ),
            },
            {
                "role": "user",
                "content": (
                    "Write a complete standalone Markdown document.\n\n"
                    "User request:\nnow generate a pdf for this"
                ),
            },
        ],
        target="ollama",
        config=config,
        http_client=client,
        directory=directory,
        user_id=user.id,
        thread_id=thread.id,
        attachment_ids=None,
        max_completion_tokens=2048,
    )
    assistant_turns = [m for m in packed.messages if m["role"] == "assistant"]
    joined = "\n".join(m["content"] for m in packed.messages)
    assert packed.explain["draft_pinned"] is True
    assert assistant_turns
    assert "EXPANDED_CV_MARKER" in assistant_turns[-1]["content"]
    assert "University of Example" in joined
    assert "University Name" not in assistant_turns[-1]["content"]
    assert "[Graduation Date]" not in assistant_turns[-1]["content"]
