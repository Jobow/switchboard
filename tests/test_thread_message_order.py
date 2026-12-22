from pathlib import Path

from switchboard.store import ThreadStore, recovered_message_order


def test_replace_messages_keeps_conversation_order(tmp_path: Path) -> None:
    store = ThreadStore(tmp_path / "threads.sqlite")
    thread = store.create_thread("Order")
    # Same-millisecond client ids can sort assistant before user by suffix.
    store.replace_messages(
        thread.id,
        [
            {
                "id": "1000-zzzzzz",
                "role": "user",
                "content": "hello",
                "meta": {},
            },
            {
                "id": "1000-aaaaaa",
                "role": "assistant",
                "content": "hi",
                "meta": {"route": "ollama"},
            },
        ],
    )
    rows = store.list_messages(thread.id)
    assert [row.role for row in rows] == ["user", "assistant"]
    assert [row.content for row in rows] == ["hello", "hi"]


def test_recovered_message_order_puts_prompt_before_reply() -> None:
    rows = [
        {
            "id": "1000-aaaaaa",
            "role": "assistant",
            "created_at": "2026-12-21T13:09:06+00:00",
        },
        {
            "id": "1000-zzzzzz",
            "role": "user",
            "created_at": "2026-12-21T13:09:06+00:00",
        },
    ]
    ordered = recovered_message_order(rows)
    assert [row["role"] for row in ordered] == ["user", "assistant"]


def test_add_message_assigns_increasing_seq(tmp_path: Path) -> None:
    store = ThreadStore(tmp_path / "threads.sqlite")
    thread = store.create_thread("Seq")
    store.add_message(thread.id, role="user", content="one")
    store.add_message(thread.id, role="assistant", content="two")
    rows = store.list_messages(thread.id)
    assert [row.content for row in rows] == ["one", "two"]
