import json

import httpx

from hybridllm.clients.openai_compat import chat, chat_completions_url
from hybridllm.system_prompt import SYSTEM_PROMPT


def test_openai_v1_base_appends_chat_completions() -> None:
    assert (
        chat_completions_url("https://api.openai.com/v1")
        == "https://api.openai.com/v1/chat/completions"
    )
    assert (
        chat_completions_url("https://api.openai.com/v1/")
        == "https://api.openai.com/v1/chat/completions"
    )


def test_unsloth_host_inserts_v1_chat_completions() -> None:
    assert (
        chat_completions_url("http://127.0.0.1:8008")
        == "http://127.0.0.1:8008/v1/chat/completions"
    )


def test_gemini_openai_compat_base_does_not_insert_extra_v1() -> None:
    expected = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert (
        chat_completions_url("https://generativelanguage.googleapis.com/v1beta/openai/")
        == expected
    )
    assert (
        chat_completions_url("https://generativelanguage.googleapis.com/v1beta/openai")
        == expected
    )


def test_chat_sends_max_tokens_and_system_message() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "model": "gemini-4-hydrogen",
                "choices": [{"message": {"role": "assistant", "content": "ok"}}],
                "usage": {"prompt_tokens": 2, "completion_tokens": 1},
            },
        )

    result = chat(
        httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
        model="gemini-4-hydrogen",
        prompt="hi",
        max_completion_tokens=64,
    )
    assert result.response == "ok"
    assert seen["payload"]["max_tokens"] == 64
    assert seen["payload"]["messages"][0]["content"] == SYSTEM_PROMPT
