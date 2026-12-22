from switchboard.directory import TeamDirectory


def test_directory_stores_chunks_and_lists_attachments() -> None:
    directory = TeamDirectory()
    user, _ = directory.create_user("attachuser", "Password1!")
    thread = directory.create_thread(user.id)
    row = directory.add_attachment(
        user.id,
        thread.id,
        filename="notes.txt",
        excerpt="hello",
        content_text="hello world from notes",
        sha256="abc",
        mime="text/plain",
        byte_size=12,
        chunks=[
            {
                "chunk_index": 0,
                "text": "hello world from notes",
                "token_estimate": 4,
                "embedding": [0.5, 0.5],
            }
        ],
    )
    assert row is not None
    assert row.chunk_count == 1
    listed = directory.list_attachments(user.id, thread.id)
    assert listed is not None and len(listed) == 1
    detail = directory.get_attachment(user.id, thread.id, row.id)
    assert detail is not None
    assert detail.content_text.startswith("hello")
    chunks = directory.list_chunks_for_attachments(user.id, thread.id, [row.id])
    assert chunks is not None and len(chunks) == 1
    assert chunks[0].filename == "notes.txt"


def test_update_thread_summary() -> None:
    directory = TeamDirectory()
    user, _ = directory.create_user("sumuser", "Password1!")
    thread = directory.create_thread(user.id)
    updated = directory.update_thread_summary(
        user.id,
        thread.id,
        summary_text="We talked about routing.",
        summary_up_to_seq=4,
    )
    assert updated is not None
    assert updated.summary_text.startswith("We talked")
    assert updated.summary_up_to_seq == 4
