import pytest

from switchboard.messages import last_user_text, normalize_messages
from switchboard.system_prompt import SYSTEM_PROMPT


def test_normalize_from_prompt_adds_system() -> None:
    messages = normalize_messages(None, prompt="hi")
    assert messages[0] == {"role": "system", "content": SYSTEM_PROMPT}
    assert messages[1] == {"role": "user", "content": "hi"}


def test_normalize_caps_history() -> None:
    history = [
        {"role": "user", "content": f"u{i}"}
        if i % 2 == 0
        else {"role": "assistant", "content": f"a{i}"}
        for i in range(30)
    ]
    messages = normalize_messages(history, max_history=4)
    non_system = [m for m in messages if m["role"] != "system"]
    assert len(non_system) == 4
    assert non_system[0]["content"] == "u26"


def test_last_user_text() -> None:
    assert (
        last_user_text(
            [
                {"role": "user", "content": "one"},
                {"role": "assistant", "content": "ok"},
                {"role": "user", "content": "two"},
            ]
        )
        == "two"
    )


def test_normalize_requires_content() -> None:
    with pytest.raises(ValueError):
        normalize_messages(None, prompt="")
