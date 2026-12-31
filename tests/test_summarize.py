from switchboard.context.summarize import (
    extractive_fallback_summary,
    refresh_summary,
    should_refresh_summary,
)


def _turns(n: int, size: int = 200) -> list[dict]:
    out = []
    for i in range(n):
        out.append(
            {
                "role": "user",
                "content": f"q{i} " + ("x" * size),
                "seq": i * 2 + 1,
            }
        )
        out.append(
            {
                "role": "assistant",
                "content": f"a{i} " + ("y" * size),
                "seq": i * 2 + 2,
            }
        )
    return out


def test_should_refresh_when_unsummarized_exceeds_trigger() -> None:
    messages = _turns(4, size=400)
    assert should_refresh_summary(
        messages, summary_up_to_seq=0, trigger_tokens=100
    )
    assert not should_refresh_summary(
        messages, summary_up_to_seq=8, trigger_tokens=100
    )


def test_refresh_summary_uses_callback_when_provided() -> None:
    messages = _turns(3, size=500)
    result = refresh_summary(
        messages,
        prior_summary=None,
        summary_up_to_seq=0,
        trigger_tokens=50,
        summarize=lambda prompt: "Compact summary of the chat.",
    )
    assert result is not None
    text, seq = result
    assert "Compact summary" in text
    assert seq == 6


def test_extractive_fallback_is_deterministic() -> None:
    messages = [
        {"role": "user", "content": "hello"},
        {"role": "assistant", "content": "hi there"},
    ]
    assert "user: hello" in extractive_fallback_summary(messages)


def test_extractive_fallback_keeps_latest_assistant_draft() -> None:
    """A long latest CV draft must survive the summary cap on a long thread."""
    messages: list[dict] = []
    for i in range(6):
        messages.append(
            {
                "role": "user",
                "content": f"earlier question {i} " + ("detail " * 20),
            }
        )
        messages.append(
            {
                "role": "assistant",
                "content": f"FAILED_STUB_MARKER older reply {i} " + ("old " * 40),
            }
        )
    messages.extend(
        [
            {"role": "user", "content": "please expand on this cv"},
            {
                "role": "assistant",
                "content": "EXPANDED_CV_MARKER Technical Delivery Manager "
                + ("role " * 80),
            },
        ]
    )
    summary = extractive_fallback_summary(messages, max_chars=1200)
    assert "EXPANDED_CV_MARKER" in summary
    assert len(summary) <= 1200
