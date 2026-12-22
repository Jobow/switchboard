from __future__ import annotations

import json
import time
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import httpx
import pytest

from switchboard.config import load_config
from switchboard.result import StreamDelta
from switchboard.router import RouterError, route_prompt, stream_route_prompt


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"

OLLAMA_CHAT = "http://127.0.0.1:11434/api/chat"
UNSLOTH_CHAT = "http://127.0.0.1:8008/v1/chat/completions"
CLOUD_CHAT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"


def _ollama_ok(content: str = "4") -> dict:
    return {
        "model": "qwen2.5:3b",
        "message": {"role": "assistant", "content": content},
        "prompt_eval_count": 8,
        "eval_count": 1,
    }


def _openai_ok(content: str = "cloud-4") -> dict:
    return {
        "model": "gemini-4-hydrogen",
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"prompt_tokens": 11, "completion_tokens": 2},
    }


def _client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    return load_config(SWITCHBOARD_TOML)


def _read_last_row(runs_dir: Path) -> dict:
    files = sorted(runs_dir.glob("*.jsonl"))
    assert files, "expected a JSONL run log"
    lines = files[-1].read_text(encoding="utf-8").strip().splitlines()
    assert lines, "expected at least one JSONL row"
    return json.loads(lines[-1])


def test_ollama_fake_http_writes_jsonl_with_tokens_and_latency(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        payload = json.loads(request.content.decode("utf-8"))
        assert payload["stream"] is False
        assert payload["model"] == "qwen2.5:1.5b-hybrid"
        assert payload["options"]["num_predict"] == config.max_completion_tokens
        roles = [message["role"] for message in payload["messages"]]
        assert roles[0] == "system"
        assert roles[-1] == "user"
        return httpx.Response(200, json=_ollama_ok("4"))

    result = route_prompt(
        "What is 2+2?",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert result.response == "4"
    assert result.route == "ollama"
    assert result.local_backend == "ollama"
    assert result.prompt_tokens == 8
    assert result.completion_tokens == 1
    assert isinstance(result.latency_ms, (int, float))
    assert result.latency_ms >= 0

    row = _read_last_row(tmp_path)
    assert row["response"] == "4"
    assert isinstance(row["prompt_tokens"], int)
    assert isinstance(row["completion_tokens"], int)
    assert isinstance(row["latency_ms"], (int, float))
    assert row["local_backend"] == "ollama"


def test_local_route_caps_generation_to_packed_reply_reserve(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        seen["num_predict"] = payload["options"]["num_predict"]
        return httpx.Response(200, json=_ollama_ok("ok"))

    route_prompt(
        "Summarize the attached role.",
        route="ollama",
        max_completion_tokens=1024,
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert seen["num_predict"] <= int(config.context.max_input_tokens_local * 0.35)
    assert seen["num_predict"] < 1024


def test_unsloth_fake_http_maps_openai_usage(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == UNSLOTH_CHAT
        return httpx.Response(200, json=_openai_ok("unsloth-4"))

    result = route_prompt(
        "What is 2+2?",
        route="unsloth",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert result.response == "unsloth-4"
    assert result.route == "unsloth"
    assert result.prompt_tokens == 11
    assert result.completion_tokens == 2
    row = _read_last_row(tmp_path)
    assert row["response"] == "unsloth-4"
    assert row["prompt_tokens"] == 11
    assert row["completion_tokens"] == 2


def test_missing_cloud_key_skips_escalation_and_stays_local(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called.append(str(request.url))
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("local-hard"))

    result = route_prompt(
        "Compare these two sorting methods.",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert called == [OLLAMA_CHAT]
    assert result.route == "ollama"
    assert result.response == "local-hard"
    assert result.escalation_skipped == "cloud_unconfigured"
    row = _read_last_row(tmp_path)
    assert row["escalation_skipped"] == "cloud_unconfigured"
    assert row["response"] == "local-hard"


def test_local_failure_falls_back_to_cloud_when_key_is_set(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called.append(str(request.url))
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(503, json={"error": "unavailable"})
        assert str(request.url) == CLOUD_CHAT
        assert request.headers.get("Authorization") == "Bearer test-key"
        return httpx.Response(200, json=_openai_ok("cloud-fallback"))

    result = route_prompt(
        "What is 2+2?",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert called == [OLLAMA_CHAT, CLOUD_CHAT]
    assert result.route == "cloud"
    assert result.response == "cloud-fallback"
    assert result.prompt_tokens == 11
    assert result.completion_tokens == 2
    assert result.fallback is True
    assert result.failed_side == "ollama"
    row = _read_last_row(tmp_path)
    assert row["response"] == "cloud-fallback"
    assert row["latency_ms"] >= 0
    assert row["fallback"] is True
    assert row["failed_side"] == "ollama"
    assert "test-key" not in json.dumps(row)


def test_cloud_failure_falls_back_to_ollama_when_key_is_set(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    called: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        called.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(503, json={"error": "unavailable"})
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(200, json=_ollama_ok("local-fallback"))

    result = route_prompt(
        "Compare these two sorting methods.",
        route="cloud",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert called == [CLOUD_CHAT, OLLAMA_CHAT]
    assert result.route == "ollama"
    assert result.response == "local-fallback"
    assert result.fallback is True
    assert result.failed_side == "cloud"
    row = _read_last_row(tmp_path)
    assert row["fallback"] is True
    assert row["failed_side"] == "cloud"
    assert "test-key" not in json.dumps(row)


def test_local_failure_without_cloud_key_names_start_command(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(RouterError, match="ollama"):
        route_prompt(
            "What is 2+2?",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
        )


def test_deadline_skips_fallback_when_budget_exhausted(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from dataclasses import replace

    import switchboard.router as router_mod

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        route_deadline_s=10,
        ollama_timeout_s=30,
        cloud_timeout_s=30,
    )
    # start, primary remaining, after primary fail, fallback remaining check
    ticks = iter([100.0, 100.0, 100.5, 109.0])
    monkeypatch.setattr(router_mod.time, "perf_counter", lambda: next(ticks))
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == OLLAMA_CHAT:
            raise httpx.ConnectError("connection refused", request=request)
        return httpx.Response(200, json=_openai_ok("late"))

    with pytest.raises(RouterError, match="deadline|failed"):
        route_prompt(
            "What is 2+2?",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
        )
    assert CLOUD_CHAT not in calls
    assert OLLAMA_CHAT in calls


def _ollama_stream_body(*parts: str, prompt_tokens: int = 3, completion_tokens: int = 2) -> bytes:
    lines: list[str] = []
    for index, part in enumerate(parts):
        done = index == len(parts) - 1
        row = {
            "model": "qwen2.5:3b",
            "message": {"role": "assistant", "content": part},
            "done": done,
        }
        if done:
            row["prompt_eval_count"] = prompt_tokens
            row["eval_count"] = completion_tokens
        lines.append(json.dumps(row))
    return ("\n".join(lines) + "\n").encode("utf-8")


def test_stream_route_emits_meta_tokens_done(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        payload = json.loads(request.content.decode("utf-8"))
        assert payload["stream"] is True
        assert payload["messages"][-1]["content"] == "again"
        return httpx.Response(200, content=_ollama_stream_body("A", "B"))

    events = list(
        stream_route_prompt(
            [
                {"role": "user", "content": "hi"},
                {"role": "assistant", "content": "hello"},
                {"role": "user", "content": "again"},
            ],
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
        )
    )
    assert events[0]["type"] == "status"
    assert events[0]["phase"] == "routing"
    assert "explain" in events[0]
    assert events[1]["type"] == "status"
    assert events[1]["phase"] == "thinking"
    meta = next(e for e in events if e["type"] == "meta")
    assert meta["route"] == "ollama"
    assert "explain" in meta
    assert [e for e in events if e["type"] == "token"] == [
        {"type": "token", "text": "A"},
        {"type": "token", "text": "B"},
    ]
    assert any(
        e.get("type") == "status" and e.get("phase") == "generating" for e in events
    )
    done = events[-1]
    assert done["type"] == "done"
    assert done["response"] == "AB"
    assert done["total_tokens"] == done["prompt_tokens"] + done["completion_tokens"]
    row = _read_last_row(tmp_path)
    assert row["response"] == "AB"
    assert row["prompt"] == "again"


def test_stream_fallback_before_first_token(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == OLLAMA_CHAT:
            raise httpx.ConnectError("connection refused", request=request)
        body = (
            'data: {"model":"gemini-4-hydrogen","choices":[{"delta":{"content":"C"}}]}\n\n'
            'data: {"model":"gemini-4-hydrogen","choices":[{"delta":{}}],'
            '"usage":{"prompt_tokens":1,"completion_tokens":1}}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, content=body.encode("utf-8"))

    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
        )
    )
    assert OLLAMA_CHAT in calls and CLOUD_CHAT in calls
    assert events[0]["type"] == "status"
    assert events[0]["phase"] == "routing"
    assert events[1]["type"] == "status"
    assert events[1]["phase"] == "thinking"
    meta = next(e for e in events if e["type"] == "meta")
    assert meta["route"] == "cloud"
    assert meta["fallback"] is True
    assert events[-1]["type"] == "done"
    assert events[-1]["response"] == "C"
    assert "explain" in events[-1]


def test_stream_ttft_timeout_falls_back_to_cloud(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import switchboard.router as router_mod

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        local_ttft_s=1,
        ollama_timeout_s=30,
    )
    calls: list[str] = []

    def fake_stream(
        target: str,
        *,
        messages,
        config,
        client,
        timeout: float,
        profile,
    ) -> Iterator[StreamDelta]:
        calls.append(target)
        if target == "ollama":

            def hang() -> Iterator[StreamDelta]:
                time.sleep(5)
                yield StreamDelta(text="late", model="local", done=True)

            return hang()

        def cloud() -> Iterator[StreamDelta]:
            yield StreamDelta(
                text="fast",
                model="gemini-test",
                prompt_tokens=2,
                completion_tokens=1,
                done=True,
            )

        return cloud()

    monkeypatch.setattr(router_mod, "_stream_target", fake_stream)

    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="ollama",
            config=config,
            http_client=_client(lambda request: httpx.Response(500)),
            runs_dir=tmp_path,
        )
    )
    assert calls == ["ollama", "cloud"]
    heartbeats = [
        e
        for e in events
        if e.get("type") == "status"
        and e.get("phase") == "thinking"
        and "wait_ms" in e
    ]
    assert heartbeats, "expected TTFT heartbeats with wait_ms"
    meta = next(e for e in events if e["type"] == "meta")
    assert meta["route"] == "cloud"
    assert meta["fallback"] is True
    assert meta["failed_side"] == "ollama"
    assert meta["explain"].get("fallback_reason") == "ttft_timeout"
    assert events[-1]["type"] == "done"
    assert events[-1]["response"] == "fast"


def test_stream_local_truncates_attachment_context(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    sent: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        sent.append(payload["messages"][-1]["content"])
        return httpx.Response(200, content=_ollama_stream_body("ok"))

    big = "Z" * 3000
    prompt = f"Please review.\n\nAttached context:\n--- doc.txt ---\n{big}"
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": prompt}],
            route="ollama",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
        )
    )
    assert events[-1]["type"] == "done"
    assert sent, "expected ollama request"
    assert "…[truncated for local]" in sent[0]
    assert len(sent[0]) < len(prompt)
