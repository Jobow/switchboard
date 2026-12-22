from switchboard.context.chunker import chunk_text


def test_chunk_text_empty() -> None:
    assert chunk_text("", chunk_tokens=50, overlap_tokens=10) == []


def test_chunk_text_single_chunk_when_short() -> None:
    chunks = chunk_text("hello world", chunk_tokens=100, overlap_tokens=10)
    assert len(chunks) == 1
    assert chunks[0].index == 0
    assert chunks[0].text == "hello world"
    assert chunks[0].token_estimate >= 1


def test_chunk_text_overlaps_and_orders() -> None:
    body = " ".join(f"word{i}" for i in range(200))
    chunks = chunk_text(body, chunk_tokens=40, overlap_tokens=8)
    assert len(chunks) > 1
    assert [c.index for c in chunks] == list(range(len(chunks)))
    # Overlap: end of chunk N should share content with start of N+1
    assert chunks[0].text[-20:] in chunks[1].text or any(
        token in chunks[1].text for token in chunks[0].text.split()[-3:]
    )
