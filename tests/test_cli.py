from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from fastapi.testclient import TestClient

from switchboard.cli import main
from switchboard.config import load_config
from switchboard.serve import create_app


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"

OLLAMA_TAGS = "http://127.0.0.1:11434/api/tags"
OLLAMA_CHAT = "http://127.0.0.1:11434/api/chat"
UNSLOTH_MODELS = "http://127.0.0.1:8008/v1/models"
AUTH_HEADERS = {"Authorization": "Bearer test-token-alpha"}


def _client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    return load_config(SWITCHBOARD_TOML)


def test_doctor_reports_ollama_up_and_unsloth_down(
    config, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == OLLAMA_TAGS:
            return httpx.Response(
                200,
                json={"models": [{"name": "qwen2.5:3b"}]},
            )
        if url == UNSLOTH_MODELS:
            raise httpx.ConnectError("connection refused", request=request)
        return httpx.Response(404, json={"error": url})

    code = main(
        ["doctor"],
        config=config,
        http_client=_client(handler),
    )
    captured = capsys.readouterr()
    assert code == 0
    assert "ollama: up" in captured.out
    assert "unsloth: down" in captured.out
    assert "qwen2.5:3b" in captured.out


def _ollama_chat_ok() -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "model": "qwen2.5:3b",
            "message": {"role": "assistant", "content": "4"},
            "prompt_eval_count": 8,
            "eval_count": 1,
        },
    )


def test_once_prints_human_reply(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        return _ollama_chat_ok()

    code = main(
        ["once", "What is 2+2?"],
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    captured = capsys.readouterr()
    assert code == 0
    assert captured.out.startswith("4\n")
    assert "Routing: ollama, qwen2.5:3b" in captured.out
    assert "Tokens: prompt 8, completion 1" in captured.out


def test_once_json_flag_prints_machine_json(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _ollama_chat_ok()

    code = main(
        ["once", "--json", "What is 2+2?"],
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    captured = capsys.readouterr()
    assert code == 0
    payload = json.loads(captured.out)
    assert payload["response"] == "4"
    assert payload["prompt_tokens"] == 8
    assert payload["route"] == "ollama"


def test_bare_prompt_dispatches_to_once(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _ollama_chat_ok()

    code = main(
        ["What is 2+2?"],
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    captured = capsys.readouterr()
    assert code == 0
    assert captured.out.startswith("4\n")


def test_once_down_server_names_start_command(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    code = main(
        ["once", "What is 2+2?"],
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path,
    )
    captured = capsys.readouterr()
    assert code == 1
    err = captured.err + captured.out
    assert "ollama" in err.lower()
    assert (
        "scripts\\host\\check-ollama.ps1" in err
        or "scripts/host/check-ollama.ps1" in err
    )


def test_batch_routes_each_jsonl_prompt(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    prompts = tmp_path / "prompts.jsonl"
    prompts.write_text('{"prompt": "What is 2+2?"}\n', encoding="utf-8")

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        return httpx.Response(
            200,
            json={
                "model": "qwen2.5:3b",
                "message": {"role": "assistant", "content": "4"},
                "prompt_eval_count": 8,
                "eval_count": 1,
            },
        )

    code = main(
        ["batch", "--json", str(prompts)],
        config=config,
        http_client=_client(handler),
        runs_dir=tmp_path / "runs",
    )
    captured = capsys.readouterr()
    assert code == 0
    payload = json.loads(captured.out.strip().splitlines()[-1])
    assert payload["response"] == "4"


def test_models_register_posts_modelfile(config, capsys: pytest.CaptureFixture[str]) -> None:
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "http://127.0.0.1:11434/api/create"
        body = json.loads(request.content.decode("utf-8"))
        seen["body"] = body
        return httpx.Response(200, json={"status": "success"})

    code = main(["models", "register"], config=config, http_client=_client(handler))
    captured = capsys.readouterr()
    assert code == 0
    assert seen["body"]["model"] == "qwen2.5:1.5b-hybrid"
    assert seen["body"]["from"] == "qwen2.5:1.5b"
    assert seen["body"]["parameters"]["num_ctx"] == 4096
    assert seen["body"]["parameters"]["num_predict"] == 512
    assert "concrete output" in seen["body"]["system"]
    assert "registered qwen2.5:1.5b-hybrid" in captured.out


def test_local_stop_unloads_configured_model(config, capsys: pytest.CaptureFixture[str]) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "http://127.0.0.1:11434/api/generate"
        body = json.loads(request.content.decode("utf-8"))
        assert body["model"] == "qwen2.5:1.5b-hybrid"
        assert body["keep_alive"] == 0
        return httpx.Response(200, json={"done": True})

    code = main(["local", "stop"], config=config, http_client=_client(handler))
    captured = capsys.readouterr()
    assert code == 0
    assert "unloaded qwen2.5:1.5b-hybrid" in captured.out


def test_serve_route_returns_success_envelope(config) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
        return _ollama_chat_ok()

    app = create_app(config=config, http_client=_client(handler))
    response = TestClient(app).post(
        "/route", json={"prompt": "What is 2+2?"}, headers=AUTH_HEADERS
    )
    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["error"] is None
    assert body["data"]["response"] == "4"
    assert body["data"]["prompt_tokens"] == 8
    assert body["data"]["completion_tokens"] == 1


def test_serve_root_returns_service_json(config) -> None:
    app = create_app(config=config, http_client=_client(lambda request: httpx.Response(404)))
    response = TestClient(app).get("/")
    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "switchboard"
    assert body["ui"] == "http://127.0.0.1:3000"


def test_serve_route_stream_emits_sse(config) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == OLLAMA_CHAT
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
        return httpx.Response(200, content=body.encode("utf-8"))

    app = create_app(config=config, http_client=_client(handler))
    response = TestClient(app).post(
        "/route/stream",
        json={"messages": [{"role": "user", "content": "hi"}], "route": "auto"},
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]
    text = response.text
    assert "data: " in text
    assert '"type": "token"' in text or '"type":"token"' in text
    assert '"type": "done"' in text or '"type":"done"' in text


def test_stream_emits_queued_heartbeats_while_local_slot_busy(
    config, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading
    import time

    monkeypatch.setenv("SWITCHBOARD_API_TOKENS", "test-token-alpha")

    def handler(request: httpx.Request) -> httpx.Response:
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
        return httpx.Response(200, content=body.encode("utf-8"))

    app = create_app(config=config, http_client=_client(handler))
    held = 0
    while app.state.gate.try_acquire("ollama"):
        held += 1
    assert held == config.local_inflight
    collected: list[str] = []

    def run() -> None:
        response = TestClient(app).post(
            "/route/stream",
            json={"messages": [{"role": "user", "content": "hi"}], "route": "ollama"},
            headers=AUTH_HEADERS,
        )
        collected.append(response.text)

    thread = threading.Thread(target=run)
    thread.start()
    time.sleep(0.3)
    for _ in range(held):
        app.state.gate.release("ollama")
    thread.join(timeout=5.0)
    text = collected[0]
    assert '"phase": "queued"' in text or '"phase":"queued"' in text
    assert '"type": "done"' in text or '"type":"done"' in text


def test_serve_route_allows_next_origin_cors(config) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return _ollama_chat_ok()

    app = create_app(config=config, http_client=_client(handler))
    client = TestClient(app)
    preflight = client.options(
        "/route",
        headers={
            "Origin": "http://127.0.0.1:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code in {200, 204}
    assert (
        preflight.headers.get("access-control-allow-origin")
        == "http://127.0.0.1:3000"
    )

    response = client.post(
        "/route",
        json={"prompt": "What is 2+2?"},
        headers={**AUTH_HEADERS, "Origin": "http://127.0.0.1:3000"},
    )
    assert response.status_code == 200
    assert (
        response.headers.get("access-control-allow-origin")
        == "http://127.0.0.1:3000"
    )
    assert response.json()["success"] is True


def test_chat_route_switch_and_exit(
    config, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from io import StringIO

    from switchboard.cli import cmd_chat

    def handler(request: httpx.Request) -> httpx.Response:
        return _ollama_chat_ok()

    stdin = StringIO("/route ollama\nWhat is 2+2?\n/exit\n")
    stdout = StringIO()
    code = cmd_chat(
        config,
        _client(handler),
        tmp_path,
        input_stream=stdin,
        output_stream=stdout,
    )
    captured = capsys.readouterr()
    assert code == 0
    assert "route set to ollama" in stdout.getvalue()
    assert captured.out.startswith("4\n")

