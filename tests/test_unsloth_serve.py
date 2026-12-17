from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from switchboard.config import load_config
from switchboard.unsloth_serve import (
    ServeError,
    bind_address,
    create_app,
    load_runtime,
)


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


@pytest.fixture
def config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    return load_config(SWITCHBOARD_TOML)


class FakeRuntime:
    model_id = "qwen2.5:3b"

    def generate(self, messages: list[dict[str, str]], max_tokens: int) -> tuple[str, int, int]:
        assert messages[-1]["content"] == "What is 2+2?"
        assert max_tokens >= 1
        return "4", 8, 1


def test_bind_address_uses_configured_unsloth_port(config) -> None:
    host, port = bind_address(config.unsloth_base_url)
    assert host == "127.0.0.1"
    assert port == 8008


def test_models_and_chat_completions_match_router_client(config) -> None:
    app = create_app(runtime=FakeRuntime(), config=config)
    client = TestClient(app)

    models = client.get("/v1/models")
    assert models.status_code == 200
    body = models.json()
    assert body["data"][0]["id"] == "qwen2.5:3b"

    chat = client.post(
        "/v1/chat/completions",
        json={
            "model": "qwen2.5:3b",
            "messages": [{"role": "user", "content": "What is 2+2?"}],
        },
    )
    assert chat.status_code == 200
    payload = chat.json()
    assert payload["choices"][0]["message"]["content"] == "4"
    assert payload["usage"]["prompt_tokens"] == 8
    assert payload["usage"]["completion_tokens"] == 1
    assert payload["model"] == "qwen2.5:3b"


def test_chat_rejects_empty_messages(config) -> None:
    app = create_app(runtime=FakeRuntime(), config=config)
    response = TestClient(app).post(
        "/v1/chat/completions",
        json={"model": "qwen2.5:3b", "messages": []},
    )
    assert response.status_code == 400
    assert response.json()["error"]


def test_load_runtime_uses_4bit_and_raises_serve_error_on_failure(config) -> None:
    seen: dict[str, object] = {}

    def fake_loader(**kwargs):
        seen.update(kwargs)
        raise RuntimeError("CUDA out of memory")

    with pytest.raises(ServeError, match="CUDA out of memory"):
        load_runtime(config, loader=fake_loader)

    assert seen["load_in_4bit"] is True
    assert seen["model_name"] == config.unsloth_hf_model


def test_unsloth_serve_module_does_not_import_torch() -> None:
    import switchboard.unsloth_serve as module

    assert "torch" not in module.__dict__
    assert "unsloth" not in module.__dict__
