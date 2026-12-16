from __future__ import annotations

import json

import httpx
import pytest

from hybridllm.clients import ollama
from hybridllm.result import ClientError
from hybridllm.system_prompt import SYSTEM_PROMPT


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
    assert seen["payload"]["messages"][0] == {
        "role": "system",
        "content": SYSTEM_PROMPT,
    }
    assert seen["payload"]["messages"][1]["content"] == "hi"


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
