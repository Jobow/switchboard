from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from hybridllm.config import load_config
from hybridllm.mcp_server import format_route_reply, route_prompt_tool, router_status_tool


REPO_ROOT = Path(__file__).resolve().parents[1]
HYBRID_TOML = REPO_ROOT / "config" / "hybrid.toml"

OLLAMA_TAGS = "http://127.0.0.1:11434/api/tags"
OLLAMA_CHAT = "http://127.0.0.1:11434/api/chat"
CLOUD_MODELS = "https://generativelanguage.googleapis.com/v1beta/openai/models"
CLOUD_CHAT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
SECRET = "super-secret-cloud-key"


def _client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def _ollama_ok(content: str = "4") -> dict:
    return {
        "model": "qwen2.5:3b",
        "message": {"role": "assistant", "content": content},
        "prompt_eval_count": 8,
        "eval_count": 1,
    }


def _cloud_ok(content: str = "cloud-4") -> dict:
    return {
        "model": "gemini-4-hydrogen",
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 11, "completion_tokens": 2},
    }


@pytest.fixture
def keyed_config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", SECRET)
    return load_config(HYBRID_TOML)


def test_config_supplies_ollama_and_cloud_without_exposing_key_in_repr(
    keyed_config,
) -> None:
    assert keyed_config.ollama_base_url == "http://127.0.0.1:11434"
    assert keyed_config.ollama_model == "qwen2.5:3b"
    assert keyed_config.cloud_base_url.startswith("https://generativelanguage.googleapis.com/")
    assert keyed_config.cloud_model == "gemini-4-hydrogen"
    assert keyed_config.cloud_configured is True
    assert keyed_config.ollama_timeout_s > 0
    assert keyed_config.cloud_timeout_s > 0
    assert SECRET not in repr(keyed_config)


def test_router_status_reports_sides_without_generating(keyed_config) -> None:
    called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called.append(f"{request.method} {request.url}")
        if str(request.url) == OLLAMA_TAGS:
            return httpx.Response(200, json={"models": [{"name": "qwen2.5:3b"}]})
        if str(request.url) == CLOUD_MODELS:
            assert request.headers.get("Authorization") == f"Bearer {SECRET}"
            return httpx.Response(200, json={"data": [{"id": "gemini-4-hydrogen"}]})
        return httpx.Response(404, json={"error": str(request.url)})

    text = router_status_tool(config=keyed_config, http_client=_client(handler))
    assert "ollama: up" in text
    assert "qwen2.5:3b" in text
    assert "cloud: up" in text
    assert "gemini-4-hydrogen" in text
    assert "unsloth" not in text.lower()
    assert SECRET not in text
    assert all("/api/chat" not in item and "/chat/completions" not in item for item in called)


def test_router_status_non_json_ollama_marks_down(keyed_config) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == OLLAMA_TAGS:
            return httpx.Response(200, text="<html>busy</html>")
        if str(request.url) == CLOUD_MODELS:
            return httpx.Response(200, json={"data": [{"id": "gemini-4-hydrogen"}]})
        return httpx.Response(404, json={"error": str(request.url)})

    text = router_status_tool(config=keyed_config, http_client=_client(handler))
    assert "ollama: down" in text
    assert "cloud: up" in text
    assert SECRET not in text


def test_router_status_missing_key_marks_cloud_down(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("HYBRID_CLOUD_API_KEY", "")
    config = load_config(HYBRID_TOML)

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_TAGS
        return httpx.Response(200, json={"models": [{"name": "qwen2.5:3b"}]})

    text = router_status_tool(config=config, http_client=_client(handler))
    assert "ollama: up" in text
    assert "cloud: down" in text
    assert SECRET not in text


def test_route_prompt_reply_leads_with_answer_then_routing_and_tokens(
    keyed_config, tmp_path: Path
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("4"))

    text = route_prompt_tool(
        "What is 2+2?",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    lines = [line for line in text.splitlines() if line.strip()]
    assert lines[0] == "4"
    assert lines[1].startswith("Routing:")
    assert "ollama" in lines[1]
    assert "qwen2.5:3b" in lines[1]
    assert "fallback" not in lines[1]
    assert lines[2].startswith("Tokens:")
    assert "prompt 8" in lines[2]
    assert "completion 1" in lines[2]
    assert "total 9" in lines[2]
    assert "latency" in lines[2]
    assert SECRET not in text
    assert "unsloth" not in text.lower()


def test_route_prompt_hard_prompt_goes_to_cloud(keyed_config, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == CLOUD_CHAT
        return httpx.Response(200, json=_cloud_ok("needs thought"))

    text = route_prompt_tool(
        "Compare these two sorting methods.",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert text.splitlines()[0] == "needs thought"
    assert "Routing: cloud" in text
    assert "gemini-4-hydrogen" in text


def test_mcp_auto_never_calls_unsloth(keyed_config, tmp_path: Path) -> None:
    config = replace(keyed_config, local_backend="unsloth")
    called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called.append(str(request.url))
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("4"))

    text = route_prompt_tool(
        "What is 2+2?",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert called == [OLLAMA_CHAT]
    assert "Routing: ollama" in text
    assert "unsloth" not in text.lower()


def test_invalid_cloud_json_falls_back_to_ollama(keyed_config, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, text="not-json")
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("from-local"))

    text = route_prompt_tool(
        "Compare these two sorting methods.",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert text.splitlines()[0] == "from-local"
    assert "Routing: ollama" in text
    assert "fallback" in text
    assert "cloud" in text


def test_route_override_rejects_unsloth(keyed_config, tmp_path: Path) -> None:
    text = route_prompt_tool(
        "What is 2+2?",
        route="unsloth",
        config=keyed_config,
        http_client=_client(lambda request: httpx.Response(500)),
        runs_dir=tmp_path,
    )
    assert text.lower().startswith("error")
    assert "unsloth" in text.lower()
    assert SECRET not in text


def test_ollama_failure_falls_back_to_cloud_and_names_failed_side(
    keyed_config, tmp_path: Path
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(503, json={"error": "down"})
        assert str(request.url) == CLOUD_CHAT
        return httpx.Response(200, json=_cloud_ok("from-cloud"))

    text = route_prompt_tool(
        "What is 2+2?",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert text.splitlines()[0] == "from-cloud"
    assert "Routing: cloud" in text
    assert "fallback" in text
    assert "ollama" in text
    row = json.loads(next(tmp_path.glob("*.jsonl")).read_text(encoding="utf-8").splitlines()[-1])
    assert row["fallback"] is True
    assert row["failed_side"] == "ollama"
    assert SECRET not in json.dumps(row)


def test_cloud_failure_falls_back_to_ollama(keyed_config, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == CLOUD_CHAT:
            raise httpx.TimeoutException("cloud hung", request=request)
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("from-local"))

    text = route_prompt_tool(
        "Compare these two sorting methods.",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert text.splitlines()[0] == "from-local"
    assert "Routing: ollama" in text
    assert "fallback" in text
    assert "cloud" in text


def test_timeout_and_errors_never_include_the_api_key(keyed_config, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.TimeoutException(
            f"timed out talking to {request.url}?key={SECRET}",
            request=request,
        )

    text = route_prompt_tool(
        "What is 2+2?",
        route="cloud",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert text.lower().startswith("error")
    assert SECRET not in text
    log_files = list(tmp_path.glob("*.jsonl"))
    assert len(log_files) == 1
    logged = log_files[0].read_text(encoding="utf-8")
    assert SECRET not in logged
    assert "[redacted]" in logged


def test_unexpected_route_error_is_redacted(
    keyed_config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_args, **_kwargs):
        raise RuntimeError(f"backend exploded with {SECRET}")

    monkeypatch.setattr("hybridllm.mcp_server.route_prompt", boom)
    text = route_prompt_tool(
        "What is 2+2?",
        config=keyed_config,
        http_client=_client(lambda request: httpx.Response(500)),
        runs_dir=tmp_path,
    )
    assert text.lower().startswith("error")
    assert SECRET not in text
    assert "[redacted]" in text


def test_jsonl_never_stores_the_api_key(keyed_config, tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok(f"echo {SECRET}"))

    text = route_prompt_tool(
        f"What is 2+2? token={SECRET}",
        config=keyed_config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert SECRET not in text
    row = json.loads(next(tmp_path.glob("*.jsonl")).read_text(encoding="utf-8").splitlines()[-1])
    dumped = json.dumps(row)
    assert SECRET not in dumped
    assert "[redacted]" in dumped


def test_format_route_reply_shape() -> None:
    text = format_route_reply(
        answer="Paris",
        route="ollama",
        model="qwen2.5:3b",
        prompt_tokens=10,
        completion_tokens=2,
        latency_ms=12.5,
        failed_side=None,
    )
    assert text.splitlines()[0] == "Paris"
    assert text.splitlines()[1] == "Routing: ollama, qwen2.5:3b"
    assert "prompt 10" in text
    assert "completion 2" in text
    assert "total 12" in text
