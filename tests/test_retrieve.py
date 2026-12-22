from switchboard.context.retrieve import cosine_similarity, rank_chunks, select_chunks


def test_cosine_identical_vectors() -> None:
    assert cosine_similarity([1.0, 0.0], [1.0, 0.0]) == 1.0


def test_cosine_orthogonal() -> None:
    assert abs(cosine_similarity([1.0, 0.0], [0.0, 1.0])) < 1e-9


def test_rank_chunks_prefers_higher_similarity() -> None:
    chunks = [
        {
            "id": "c1",
            "attachment_id": "a1",
            "filename": "a.txt",
            "text": "cats",
            "token_estimate": 1,
            "embedding": [1.0, 0.0],
        },
        {
            "id": "c2",
            "attachment_id": "a1",
            "filename": "a.txt",
            "text": "dogs",
            "token_estimate": 1,
            "embedding": [0.0, 1.0],
        },
    ]
    ranked = rank_chunks([0.0, 1.0], chunks, top_k=1)
    assert len(ranked) == 1
    assert ranked[0].chunk_id == "c2"
    assert ranked[0].text == "dogs"


def test_rank_chunks_falls_back_to_order_without_embeddings() -> None:
    chunks = [
        {
            "id": "c1",
            "attachment_id": "a1",
            "filename": "a.txt",
            "text": "first",
            "token_estimate": 1,
            "embedding": [],
        },
        {
            "id": "c2",
            "attachment_id": "a1",
            "filename": "a.txt",
            "text": "second",
            "token_estimate": 1,
            "embedding": [],
        },
    ]
    ranked = rank_chunks([], chunks, top_k=1)
    assert ranked[0].chunk_id == "c1"


def test_select_chunks_keeps_a_chunk_from_each_attachment() -> None:
    """A gap question must not retrieve only the longer CV and drop the job file."""
    chunks = [
        {
            "id": "cv-1",
            "attachment_id": "cv",
            "filename": "cv.pdf",
            "text": "ITIL ICT4D working group",
            "token_estimate": 8,
            "embedding": [0.0, 1.0],
        },
        {
            "id": "cv-2",
            "attachment_id": "cv",
            "filename": "cv.pdf",
            "text": "NRC regional coordinator",
            "token_estimate": 8,
            "embedding": [0.1, 0.9],
        },
        {
            "id": "cv-3",
            "attachment_id": "cv",
            "filename": "cv.pdf",
            "text": "Application support",
            "token_estimate": 8,
            "embedding": [0.2, 0.8],
        },
        {
            "id": "job-1",
            "attachment_id": "job",
            "filename": "job.pdf",
            "text": "Must-have: Application Manager on Power BI",
            "token_estimate": 10,
            "embedding": [0.7, 0.3],
        },
    ]
    selected = select_chunks([0.0, 1.0], chunks, top_k=3)
    filenames = {row.filename for row in selected}
    assert "cv.pdf" in filenames
    assert "job.pdf" in filenames
    assert len(selected) == 3
