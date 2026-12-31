from __future__ import annotations

import json

import httpx
import pytest

from switchboard.clients import ollama
from switchboard.result import ClientError
from switchboard.system_prompt import SYSTEM_PROMPT


def test_chat_accepts_message_history() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "ok"},
                "prompt_eval_count": 3,
                "eval_count": 1,
            },
        )

    result = ollama.chat(
        httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://127.0.0.1:11434",
        model="qwen2.5:3b",
        messages=[
            {"role": "user", "content": "hi"},
            {"role": "assistant", "content": "hello"},
            {"role": "user", "content": "again"},
        ],
    )
    assert result.response == "ok"
    roles = [m["role"] for m in seen["payload"]["messages"]]
    assert roles[0] == "system"
    assert roles[-1] == "user"
    assert seen["payload"]["messages"][-1]["content"] == "again"


def test_chat_stream_yields_tokens_then_done() -> None:
    body = (
        json.dumps(
            {
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "Hel"},
                "done": False,
            }
        )
        + "\n"
        + json.dumps(
            {
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "lo"},
                "done": True,
                "prompt_eval_count": 2,
                "eval_count": 2,
            }
        )
        + "\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        assert payload["stream"] is True
        return httpx.Response(200, content=body.encode("utf-8"))

    deltas = list(
        ollama.chat_stream(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="http://127.0.0.1:11434",
            model="qwen2.5:3b",
            prompt="hi",
        )
    )
    assert [d.text for d in deltas if d.text] == ["Hel", "lo"]
    assert deltas[-1].done is True
    assert deltas[-1].prompt_tokens == 2
    assert deltas[-1].completion_tokens == 2


def test_chat_stream_yields_thinking_then_tokens() -> None:
    body = (
        json.dumps(
            {
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "thinking": "plan", "content": ""},
                "done": False,
            }
        )
        + "\n"
        + json.dumps(
            {
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "ok"},
                "done": True,
                "prompt_eval_count": 1,
                "eval_count": 1,
            }
        )
        + "\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body.encode("utf-8"))

    deltas = list(
        ollama.chat_stream(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="http://127.0.0.1:11434",
            model="qwen2.5:3b",
            prompt="hi",
        )
    )
    assert [d.thinking for d in deltas if d.thinking] == ["plan"]
    assert [d.text for d in deltas if d.text] == ["ok"]
    assert deltas[-1].done is True


def test_chat_sends_num_predict_and_system_message() -> None:
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "ok"},
                "prompt_eval_count": 3,
                "eval_count": 1,
            },
        )

    result = ollama.chat(
        httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://127.0.0.1:11434",
        model="qwen2.5:3b",
        prompt="hi",
        max_completion_tokens=128,
    )
    assert result.response == "ok"
    assert seen["payload"]["options"]["num_predict"] == 128
    assert seen["payload"]["options"]["num_ctx"] == 512
    assert seen["payload"]["options"]["repeat_penalty"] >= 1.1
    assert seen["payload"]["keep_alive"] == ollama.OLLAMA_KEEP_ALIVE
    assert seen["payload"]["messages"][0] == {
        "role": "system",
        "content": SYSTEM_PROMPT,
    }
    assert seen["payload"]["messages"][1]["content"] == "hi"


def test_parse_modelfile_keeps_parameters_and_system() -> None:
    parsed = ollama._parse_modelfile(
        'FROM qwen2.5:1.5b\nPARAMETER num_ctx 1024\nPARAMETER temperature 0.3\n'
        'SYSTEM """Stay concise."""\n'
    )
    assert parsed["from"] == "qwen2.5:1.5b"
    assert parsed["parameters"] == {"num_ctx": 1024, "temperature": 0.3}
    assert parsed["system"] == "Stay concise."


def test_estimate_num_ctx_scales_with_prompt() -> None:
    short = [{"role": "user", "content": "hi"}]
    assert ollama._estimate_num_ctx(short, max_completion_tokens=64) == 512
    long = [{"role": "user", "content": "x" * 5000}]
    assert ollama._estimate_num_ctx(long, max_completion_tokens=128) == 2048
    assert ollama._estimate_num_ctx(short, max_completion_tokens=2048) == 4096


def test_chat_stream_sends_keep_alive_and_num_ctx() -> None:
    seen: dict = {}
    body = (
        json.dumps(
            {
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "ok"},
                "done": True,
                "prompt_eval_count": 1,
                "eval_count": 1,
            }
        )
        + "\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(200, content=body.encode("utf-8"))

    list(
        ollama.chat_stream(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="http://127.0.0.1:11434",
            model="qwen2.5:3b",
            prompt="hi",
            max_completion_tokens=64,
        )
    )
    assert seen["payload"]["keep_alive"] == ollama.OLLAMA_KEEP_ALIVE
    assert seen["payload"]["options"]["num_ctx"] == 512
    assert seen["payload"]["options"]["num_predict"] == 64


def test_chat_retries_once_on_connect_error() -> None:
    attempts = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise httpx.ConnectError("connection refused", request=request)
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "ok"},
                "prompt_eval_count": 1,
                "eval_count": 1,
            },
        )

    result = ollama.chat(
        httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://127.0.0.1:11434",
        model="qwen2.5:3b",
        prompt="hi",
    )
    assert result.response == "ok"
    assert attempts["n"] == 2


def test_empty_response_raises() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "   "},
                "prompt_eval_count": 1,
                "eval_count": 0,
            },
        )

    with pytest.raises(ClientError, match="empty"):
        ollama.chat(
            httpx.Client(transport=httpx.MockTransport(handler)),
            base_url="http://127.0.0.1:11434",
            model="qwen2.5:3b",
            prompt="hi",
        )
