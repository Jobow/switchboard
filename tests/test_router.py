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
        max_completion_tokens=2048,
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert seen["num_predict"] == 1433

    route_prompt(
        "Write a complete standalone Markdown document.\n\n"
        "User request:\nnow generate a pdf for this",
        route="ollama",
        max_completion_tokens=2048,
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert seen["num_predict"] == 2048


def test_local_chat_route_keeps_packed_reply_share(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content.decode("utf-8"))
        seen["num_predict"] = payload["options"]["num_predict"]
        return httpx.Response(200, json=_ollama_ok("ok"))

    route_prompt(
        "What is 2+2?",
        route="ollama",
        max_completion_tokens=512,
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    assert seen["num_predict"] == 512
    assert seen["num_predict"] <= int(config.context.max_input_tokens_local * 0.35)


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


_RESTATED_CV = (
    "Certainly! Let's analyze your CV:\n\n"
    "Professional Experience:\n"
    "Example Org\n"
    "Platform lead.\n\n"
    "Education:\n"
    "University of Example\n"
)
_FINDINGS_CV = (
    "### Findings\nThe CV shows delivery experience at Example Org.\n\n"
    "### Strengths\nClear roles.\n\n"
    "### Gaps\nFew metrics.\n"
)


def test_route_retries_local_analysis_when_reply_restates_cv(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        payload = json.loads(request.content.decode("utf-8"))
        assert payload["stream"] is False
        if calls["n"] == 1:
            return httpx.Response(200, json=_ollama_ok(_RESTATED_CV))
        last = payload["messages"][-1]["content"].lower()
        assert "restated" in last or "findings" in last
        return httpx.Response(200, json=_ollama_ok(_FINDINGS_CV))

    result = route_prompt(
        "look deeply into this cv",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        attachment_ids=["cv-1"],
    )
    assert calls["n"] == 2
    assert "Findings" in result.response
    assert "Let's analyze your CV" not in result.response
    assert result.route == "ollama"


def test_route_falls_back_to_cloud_when_local_analysis_restates(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(200, json=_ollama_ok(_RESTATED_CV))
        return httpx.Response(200, json=_openai_ok(_FINDINGS_CV))

    result = route_prompt(
        "analyze my cv",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        attachment_ids=["cv-1"],
    )
    assert OLLAMA_CHAT in calls and CLOUD_CHAT in calls
    assert result.route == "cloud"
    assert result.fallback is True
    assert result.fallback_reason == "analysis_restatement"
    assert "Findings" in result.response


def test_stream_falls_back_when_local_analysis_restates(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(200, content=_ollama_stream_body(_RESTATED_CV))
        return httpx.Response(200, json=_openai_ok(_FINDINGS_CV))

    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "look deeply into this cv"}],
            route="ollama",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
            attachment_ids=["cv-1"],
        )
    )
    done = events[-1]
    assert done["type"] == "done"
    assert done["route"] == "cloud"
    assert done["fallback"] is True
    assert done["fallback_reason"] == "analysis_restatement"
    assert "Findings" in done["response"]
    assert CLOUD_CHAT in calls


def test_route_does_not_repair_rewrite_that_looks_like_a_cv(
    config, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    calls = {"n": 0}
    rewritten = (
        "# Alex Example\n\n"
        "Professional Experience:\nExample Org\n\n"
        "Education:\nUniversity of Example\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(200, json=_ollama_ok(rewritten))

    result = route_prompt(
        "please review and refine this cv",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        attachment_ids=["cv-1"],
    )
    assert calls["n"] == 1
    assert "University of Example" in result.response


def test_cloud_restatement_repair_restores_route_gate(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(200, json=_ollama_ok(_RESTATED_CV))
        return httpx.Response(200, json=_openai_ok(_RESTATED_CV))

    result = route_prompt(
        "analyze my cv",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        attachment_ids=["cv-1"],
        gate=gate,
    )
    assert "Let's analyze your CV" in result.response
    assert gate.try_acquire("ollama")
    gate.release("ollama")
    assert gate.try_acquire("cloud")
    gate.release("cloud")


def test_failed_restore_does_not_double_release_or_hide_busy(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(load_config(SWITCHBOARD_TOML), route_deadline_s=8)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    local_taken = threading.Event()

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(200, json=_ollama_ok(_RESTATED_CV))
        if not local_taken.is_set():
            gate.acquire("ollama", timeout_s=1.0)
            local_taken.set()
        return httpx.Response(200, json=_openai_ok(_RESTATED_CV))

    result = route_prompt(
        "analyze my cv",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        attachment_ids=["cv-1"],
        gate=gate,
    )
    assert result.response
    assert local_taken.is_set()
    gate.release("ollama")
    assert gate.try_acquire("ollama")
    gate.release("ollama")
    assert gate.try_acquire("cloud")
    gate.release("cloud")


def test_stream_repair_cancel_does_not_leak_gate_slot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = load_config(SWITCHBOARD_TOML)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    gate.acquire("cloud")
    cancelled = threading.Event()

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == OLLAMA_CHAT:
            return httpx.Response(200, content=_ollama_stream_body(_RESTATED_CV))
        return httpx.Response(200, json=_openai_ok(_FINDINGS_CV))

    def run() -> None:
        list(
            stream_route_prompt(
                [{"role": "user", "content": "look deeply into this cv"}],
                route="ollama",
                config=config,
                http_client=_client(handler),
                runs_dir=tmp_path,
                attachment_ids=["cv-1"],
                gate=gate,
                should_cancel=cancelled.is_set,
            )
        )

    thread = threading.Thread(target=run)
    thread.start()
    deadline = time.time() + 5.0
    held_local = False
    while time.time() < deadline:
        if gate.try_acquire("ollama"):
            held_local = True
            break
        time.sleep(0.05)
    assert held_local, "repair never released the local slot"
    cancelled.set()
    thread.join(timeout=8.0)
    assert thread.is_alive() is False
    gate.release("ollama")
    gate.release("cloud")
    time.sleep(1.5)
    assert gate.try_acquire("ollama"), "repair restore leaked the local slot"
    gate.release("ollama")
    assert gate.try_acquire("cloud"), "repair leaked the cloud slot"
    gate.release("cloud")


def _hold_local(gate) -> None:
    gate.acquire("ollama")


def test_stream_waits_for_busy_local_slot_then_runs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    config = load_config(SWITCHBOARD_TOML)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    events: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_ollama_stream_body("queued-ok"))

    def run() -> None:
        events.extend(
            stream_route_prompt(
                [{"role": "user", "content": "hi"}],
                route="ollama",
                config=config,
                http_client=_client(handler),
                runs_dir=tmp_path,
                gate=gate,
            )
        )

    thread = threading.Thread(target=run)
    thread.start()
    time.sleep(0.25)
    assert thread.is_alive()
    assert not any(event.get("type") == "error" for event in events)
    gate.release("ollama")
    thread.join(timeout=5.0)
    assert events[-1]["type"] == "done"
    assert events[-1]["response"] == "queued-ok"
    queued = [
        event
        for event in events
        if event.get("type") == "status" and event.get("phase") == "queued"
    ]
    assert queued, "expected queued wait heartbeats"


def _cloud_stream_body(content: str = "cloud-ok") -> bytes:
    body = (
        f'data: {{"model":"gemini-4-hydrogen","choices":[{{"delta":{{"content":"{content}"}}}}]}}\n\n'
        'data: {"model":"gemini-4-hydrogen","choices":[{"delta":{}}],'
        '"usage":{"prompt_tokens":1,"completion_tokens":1}}\n\n'
        "data: [DONE]\n\n"
    )
    return body.encode("utf-8")


def test_forced_local_busy_overflows_to_cloud_immediately(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_wait_seconds=8,
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, content=_cloud_stream_body("cloud-ok"))
        return httpx.Response(200, content=_ollama_stream_body("local-should-not-run"))

    started = time.perf_counter()
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="ollama",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
            gate=gate,
        )
    )
    elapsed = time.perf_counter() - started
    queued = [
        event
        for event in events
        if event.get("type") == "status" and event.get("phase") == "queued"
    ]
    gate.release("ollama")
    assert elapsed < 1.0
    assert not queued
    assert events[-1]["type"] == "done"
    assert events[-1]["route"] == "cloud"
    assert events[-1]["fallback"] is True
    assert events[-1]["fallback_reason"] == "local_busy"
    assert events[-1]["response"] == "cloud-ok"
    assert CLOUD_CHAT in calls
    assert OLLAMA_CHAT not in calls


def test_auto_busy_local_overflows_to_cloud_immediately(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_wait_seconds=8,
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, content=_cloud_stream_body("cloud-ok"))
        return httpx.Response(200, content=_ollama_stream_body("local-should-not-run"))

    started = time.perf_counter()
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="auto",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
            gate=gate,
        )
    )
    elapsed = time.perf_counter() - started
    gate.release("ollama")
    assert elapsed < 1.0
    assert events[-1]["type"] == "done"
    assert events[-1]["route"] == "cloud"
    assert events[-1]["fallback"] is True
    assert events[-1]["fallback_reason"] == "local_busy"
    assert events[-1]["response"] == "cloud-ok"
    assert CLOUD_CHAT in calls
    assert OLLAMA_CHAT not in calls


def test_auto_busy_local_waits_when_overflow_disabled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_wait_seconds=1,
        auto_overflow_when_busy=False,
        route_deadline_s=3,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    calls: list[str] = []
    events: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, content=_ollama_stream_body("waited-local"))

    def run() -> None:
        events.extend(
            stream_route_prompt(
                [{"role": "user", "content": "hi"}],
                route="auto",
                config=config,
                http_client=_client(handler),
                runs_dir=tmp_path,
                gate=gate,
            )
        )

    thread = threading.Thread(target=run)
    thread.start()
    time.sleep(0.45)
    assert CLOUD_CHAT not in calls
    gate.release("ollama")
    thread.join(timeout=5.0)
    assert events[-1]["type"] == "done"
    assert events[-1]["route"] == "ollama"
    assert events[-1]["response"] == "waited-local"


def test_busy_local_timeout_is_not_reported_as_unavailable(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    config = replace(load_config(SWITCHBOARD_TOML), route_deadline_s=1)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="ollama",
            config=config,
            http_client=_client(lambda request: httpx.Response(500)),
            runs_dir=tmp_path,
            gate=gate,
        )
    )
    gate.release("ollama")
    error = next(event for event in events if event.get("type") == "error")
    message = str(error["message"]).lower()
    assert "busy" in message
    assert "unavailable" not in message
    assert "start ollama" not in message


def test_nonstream_waits_for_busy_local_slot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    config = load_config(SWITCHBOARD_TOML)
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    result_box: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_ollama_ok("after-wait"))

    def run() -> None:
        result_box["result"] = route_prompt(
            "hi",
            route="ollama",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
            gate=gate,
        )

    thread = threading.Thread(target=run)
    thread.start()
    time.sleep(0.2)
    assert thread.is_alive()
    gate.release("ollama")
    thread.join(timeout=5.0)
    result = result_box["result"]
    assert getattr(result, "response") == "after-wait"


def test_nonstream_forced_local_busy_overflows_to_cloud_immediately(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_wait_seconds=8,
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, json=_openai_ok("cloud-ok"))
        return httpx.Response(200, json=_ollama_ok("local-should-not-run"))

    started = time.perf_counter()
    result = route_prompt(
        "hi",
        route="ollama",
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
        gate=gate,
    )
    elapsed = time.perf_counter() - started
    gate.release("ollama")
    assert elapsed < 1.0
    assert result.route == "cloud"
    assert result.fallback is True
    assert result.fallback_reason == "local_busy"
    assert result.response == "cloud-ok"
    assert CLOUD_CHAT in calls
    assert OLLAMA_CHAT not in calls


def test_nonstream_overflow_pack_failure_releases_cloud_slot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate
    from switchboard import router as router_mod

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    original_pack = router_mod._pack_messages

    def boom_on_cloud(*args, **kwargs):
        target = kwargs.get("target")
        if target is None and len(args) > 1:
            target = args[1]
        if target == "cloud":
            raise RuntimeError("pack-fail")
        return original_pack(*args, **kwargs)

    monkeypatch.setattr(router_mod, "_pack_messages", boom_on_cloud)

    with pytest.raises(RuntimeError, match="pack-fail"):
        route_prompt(
            "hi",
            route="ollama",
            config=config,
            http_client=_client(lambda request: httpx.Response(500)),
            runs_dir=tmp_path,
            gate=gate,
        )

    gate.release("ollama")
    assert gate.try_acquire("cloud"), "overflow pack failure leaked the cloud slot"
    gate.release("cloud")


def test_stream_overflow_cloud_full_reports_cloud_busy(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_when_busy=True,
        route_deadline_s=1,
    )
    gate = RouteGate(local_inflight=1, cloud_inflight=1)
    _hold_local(gate)
    gate.acquire("cloud")
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="ollama",
            config=config,
            http_client=_client(lambda request: httpx.Response(500)),
            runs_dir=tmp_path,
            gate=gate,
        )
    )
    gate.release("ollama")
    gate.release("cloud")
    error = next(event for event in events if event.get("type") == "error")
    message = str(error["message"]).lower()
    assert "cloud" in message
    assert "busy" in message
    assert "local route is busy" not in message


def _overlap_local_streams(
    *,
    tmp_path: Path,
    gate,
    config,
    count: int,
    monkeypatch: pytest.MonkeyPatch,
) -> list[list[dict]]:
    import threading

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    barrier = threading.Barrier(count)
    results: list[list[dict]] = [[] for _ in range(count)]
    calls: list[str] = []
    lock = threading.Lock()

    def handler(request: httpx.Request) -> httpx.Response:
        with lock:
            calls.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, content=_cloud_stream_body("cloud-ok"))
        barrier.wait(timeout=2.0)
        return httpx.Response(200, content=_ollama_stream_body("local-ok"))

    def run(index: int) -> None:
        results[index] = list(
            stream_route_prompt(
                [{"role": "user", "content": "hi"}],
                route="ollama",
                config=config,
                http_client=_client(handler),
                runs_dir=tmp_path,
                gate=gate,
            )
        )

    threads = [threading.Thread(target=run, args=(index,)) for index in range(count)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=5.0)
        assert thread.is_alive() is False
    return results


def test_two_overlapping_local_streams_stay_local_when_pool_has_room(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=2, cloud_inflight=1)
    results = _overlap_local_streams(
        tmp_path=tmp_path,
        gate=gate,
        config=config,
        count=2,
        monkeypatch=monkeypatch,
    )
    for events in results:
        queued = [
            event
            for event in events
            if event.get("type") == "status" and event.get("phase") == "queued"
        ]
        assert not queued
        assert events[-1]["type"] == "done"
        assert events[-1]["route"] == "ollama"
        assert events[-1]["fallback"] is False
        assert events[-1]["response"] == "local-ok"
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is False
    gate.release("ollama")
    gate.release("ollama")


def test_third_local_stream_overflows_when_two_slot_pool_is_full(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_when_busy=True,
        route_deadline_s=4,
    )
    gate = RouteGate(local_inflight=2, cloud_inflight=1)
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is True
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        if str(request.url) == CLOUD_CHAT:
            return httpx.Response(200, content=_cloud_stream_body("cloud-ok"))
        return httpx.Response(200, content=_ollama_stream_body("local-should-not-run"))

    started = time.perf_counter()
    events = list(
        stream_route_prompt(
            [{"role": "user", "content": "hi"}],
            route="ollama",
            config=config,
            http_client=_client(handler),
            runs_dir=tmp_path,
            gate=gate,
        )
    )
    elapsed = time.perf_counter() - started
    queued = [
        event
        for event in events
        if event.get("type") == "status" and event.get("phase") == "queued"
    ]
    gate.release("ollama")
    gate.release("ollama")
    assert elapsed < 1.0
    assert not queued
    assert events[-1]["type"] == "done"
    assert events[-1]["route"] == "cloud"
    assert events[-1]["fallback_reason"] == "local_busy"
    assert CLOUD_CHAT in calls
    assert OLLAMA_CHAT not in calls


def test_full_local_pool_waits_when_overflow_disabled(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    from switchboard.gate import RouteGate

    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "test-key")
    config = replace(
        load_config(SWITCHBOARD_TOML),
        auto_overflow_when_busy=False,
        route_deadline_s=3,
    )
    gate = RouteGate(local_inflight=2, cloud_inflight=1)
    assert gate.try_acquire("ollama") is True
    assert gate.try_acquire("ollama") is True
    events: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_ollama_stream_body("waited-local"))

    def run() -> None:
        events.extend(
            stream_route_prompt(
                [{"role": "user", "content": "hi"}],
                route="ollama",
                config=config,
                http_client=_client(handler),
                runs_dir=tmp_path,
                gate=gate,
            )
        )

    thread = threading.Thread(target=run)
    thread.start()
    time.sleep(0.35)
    assert thread.is_alive()
    gate.release("ollama")
    thread.join(timeout=5.0)
    gate.release("ollama")
    assert events[-1]["type"] == "done"
    assert events[-1]["route"] == "ollama"
    assert events[-1]["response"] == "waited-local"
