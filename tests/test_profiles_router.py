from pathlib import Path

import httpx
import pytest

from switchboard.config import load_config
from switchboard.router import resolve_profile, route_prompt


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


def test_resolve_profile_defaults() -> None:
    config = load_config(SWITCHBOARD_TOML)
    chat = resolve_profile(config, "chat")
    code = resolve_profile(config, "code")
    concise = resolve_profile(config, "concise")
    unknown = resolve_profile(config, "nope")
    assert chat.max_completion_tokens == 128
    assert code.max_completion_tokens == 256
    assert concise.max_completion_tokens == 64
    assert unknown.name == "chat"


def test_route_prompt_honors_profile_system_prompt(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    config = load_config(SWITCHBOARD_TOML)
    object.__setattr__(config, "route_deadline_s", 2)
    object.__setattr__(config, "ollama_timeout_s", 1)

    captured: dict = {}

    def fake_chat(client, **kwargs):
        captured.update(kwargs)
        from switchboard.result import BackendResult

        return BackendResult(
            response="ok",
            model="mock",
            prompt_tokens=1,
            completion_tokens=1,
        )

    monkeypatch.setattr("switchboard.router.ollama.chat", fake_chat)

    result = route_prompt(
        "hello",
        route="ollama",
        profile="code",
        config=config,
        http_client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200))),
        runs_dir=tmp_path,
    )
    assert result.response == "ok"
    assert captured["system_prompt"] == config.profiles["code"].system_prompt
    assert captured["max_completion_tokens"] == 256
    assert captured["temperature"] == config.profiles["code"].temperature


def test_route_prompt_honors_explicit_temperature(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    config = load_config(SWITCHBOARD_TOML)
    object.__setattr__(config, "route_deadline_s", 2)
    object.__setattr__(config, "ollama_timeout_s", 1)
    captured: dict = {}

    def fake_chat(client, **kwargs):
        captured.update(kwargs)
        from switchboard.result import BackendResult

        return BackendResult(
            response="ok",
            model="mock",
            prompt_tokens=1,
            completion_tokens=1,
        )

    monkeypatch.setattr("switchboard.router.ollama.chat", fake_chat)
    route_prompt(
        "hello",
        route="ollama",
        profile="chat",
        temperature=0.9,
        max_completion_tokens=64,
        config=config,
        http_client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200))),
        runs_dir=tmp_path,
    )
    assert captured["temperature"] == 0.9
    assert captured["max_completion_tokens"] == 64
