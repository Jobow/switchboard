import json

import httpx

from switchboard.clients.openai_compat import chat, chat_completions_url, chat_stream
from switchboard.system_prompt import SYSTEM_PROMPT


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


def test_chat_stream_parses_sse_deltas() -> None:
    body = (
        'data: {"model":"gemini-4-hydrogen","choices":[{"delta":{"content":"Hi"}}]}\n\n'
        'data: {"model":"gemini-4-hydrogen","choices":[{"delta":{"content":"!"}}],'
        '"usage":{"prompt_tokens":1,"completion_tokens":2}}\n\n'
        "data: [DONE]\n\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        assert payload["stream"] is True
        assert payload["stream_options"] == {"include_usage": True}
        return httpx.Response(200, content=body.encode("utf-8"))

    deltas = list(
        chat_stream(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            model="gemini-4-hydrogen",
            prompt="hi",
        )
    )
    assert [d.text for d in deltas if d.text] == ["Hi", "!"]
    assert deltas[-1].done is True
    assert deltas[-1].prompt_tokens == 1
    assert deltas[-1].completion_tokens == 2


def test_chat_stream_reads_usage_only_final_chunk() -> None:
    body = (
        'data: {"model":"gemini-3.5-flash-lite","choices":[{"delta":{"content":"Hi"}}]}\n\n'
        'data: {"model":"gemini-3.5-flash-lite","choices":[],'
        '"usage":{"prompt_tokens":9,"completion_tokens":4,"total_tokens":13}}\n\n'
        "data: [DONE]\n\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body.encode("utf-8"))

    deltas = list(
        chat_stream(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            model="gemini-3.5-flash-lite",
            prompt="hi",
        )
    )
    assert deltas[-1].prompt_tokens == 9
    assert deltas[-1].completion_tokens == 4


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
