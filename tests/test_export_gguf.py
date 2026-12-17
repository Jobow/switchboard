from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from switchboard.config import load_config
from switchboard.export_gguf import ExportError, export_and_register, gguf_modelfile


REPO_ROOT = Path(__file__).resolve().parents[1]
SWITCHBOARD_TOML = REPO_ROOT / "config" / "switchboard.toml"


@pytest.fixture
def config(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("SWITCHBOARD_CLOUD_API_KEY", "")
    return load_config(SWITCHBOARD_TOML)


def test_gguf_modelfile_points_at_checkpoint(tmp_path: Path) -> None:
    gguf = tmp_path / "qwen2.5-3b.gguf"
    text = gguf_modelfile(gguf)
    assert f"FROM {gguf.resolve()}" in text or f"FROM {gguf}" in text
    assert "PARAMETER temperature" in text


def test_export_writes_gguf_and_registers_with_ollama(
    config, tmp_path: Path
) -> None:
    checkpoints = tmp_path / "checkpoints"
    seen: dict[str, str] = {}

    def fake_export(model_name: str, output_dir: Path) -> Path:
        output_dir.mkdir(parents=True, exist_ok=True)
        path = output_dir / "model.gguf"
        path.write_bytes(b"gguf")
        seen["model_name"] = model_name
        return path

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.startswith("http://127.0.0.1:11434/api/blobs/sha256:"):
            seen["blob"] = url.rsplit("/", 1)[-1]
            return httpx.Response(200, json={"status": "success"})
        assert url == "http://127.0.0.1:11434/api/create"
        body = json.loads(request.content.decode("utf-8"))
        seen["register_name"] = body["model"]
        seen["files"] = body["files"]
        return httpx.Response(200, json={"status": "success"})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    result = export_and_register(
        config,
        checkpoints_dir=checkpoints,
        exporter=fake_export,
        http_client=client,
        register_name="qwen2.5:3b-hybrid",
    )
    assert result.is_file()
    assert result.parent == checkpoints
    assert seen["model_name"] == config.unsloth_hf_model
    assert seen["register_name"] == "qwen2.5:3b-hybrid"
    assert result.name in seen["files"]
    assert seen["blob"].startswith("sha256:")


def test_export_failure_is_export_error(config, tmp_path: Path) -> None:
    def fake_export(model_name: str, output_dir: Path) -> Path:
        raise RuntimeError("llama.cpp missing")

    with pytest.raises(ExportError, match="llama.cpp missing"):
        export_and_register(
            config,
            checkpoints_dir=tmp_path,
            exporter=fake_export,
            http_client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))),
        )


def test_default_exporter_search_prefers_q4_sibling(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from switchboard import export_gguf

    checkpoints = tmp_path / "checkpoints"
    sibling = tmp_path / "checkpoints_gguf"
    checkpoints.mkdir()
    sibling.mkdir()
    (sibling / "model.F16.gguf").write_bytes(b"f16")
    q4 = sibling / "model.Q4_K_M.gguf"
    q4.write_bytes(b"q4")

    def fake_from_pretrained(**kwargs):
        class Model:
            def save_pretrained_gguf(self, *args, **kwargs):
                return None

        return Model(), object()

    class FakeUnsloth:
        FastLanguageModel = type(
            "FastLanguageModel",
            (),
            {"from_pretrained": staticmethod(fake_from_pretrained)},
        )

    monkeypatch.setitem(__import__("sys").modules, "unsloth", FakeUnsloth)
    path = export_gguf._default_exporter("unsloth/Qwen2.5-3B-Instruct", checkpoints)
    assert path == checkpoints / "model.Q4_K_M.gguf"
    assert path.read_bytes() == b"q4"


def test_export_module_does_not_import_torch() -> None:
    import switchboard.export_gguf as module

    assert "torch" not in module.__dict__
    assert "unsloth" not in module.__dict__
