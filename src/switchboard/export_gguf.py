"""Export the Unsloth model to GGUF and register it with Ollama."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import Callable

import httpx

from switchboard.clients import ollama
from switchboard.config import SwitchboardConfig, load_config
from switchboard.result import ClientError

Exporter = Callable[[str, Path], Path]
REGISTER_NAME = "qwen2.5:3b-hybrid"


class ExportError(RuntimeError):
    """Raised when GGUF export or Ollama registration fails."""


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def gguf_modelfile(gguf_path: Path) -> str:
    resolved = gguf_path.resolve()
    return f"FROM {resolved}\nPARAMETER temperature 0.7\n"


def _default_exporter(model_name: str, output_dir: Path) -> Path:
    from unsloth import FastLanguageModel

    output_dir.mkdir(parents=True, exist_ok=True)
    # llama.cpp cannot convert bitsandbytes 4-bit weights. GGUF needs 16-bit.
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=model_name,
        max_seq_length=1024,
        dtype=None,
        load_in_4bit=False,
        load_in_16bit=True,
    )
    model.save_pretrained_gguf(
        str(output_dir),
        tokenizer,
        quantization_method="q4_k_m",
    )
    search_dirs = [output_dir, output_dir.parent / f"{output_dir.name}_gguf"]
    matches: list[Path] = []
    for directory in search_dirs:
        if directory.is_dir():
            matches.extend(directory.glob("*.gguf"))
    quantized = [path for path in matches if "Q4_K_M" in path.name.upper()]
    chosen = sorted(quantized or matches)
    if not chosen:
        raise ExportError(f"no GGUF file written under {output_dir}")
    source = chosen[-1]
    destination = output_dir / source.name
    if source.resolve() != destination.resolve():
        destination.write_bytes(source.read_bytes())
    return destination


def export_and_register(
    config: SwitchboardConfig,
    *,
    checkpoints_dir: Path | None = None,
    exporter: Exporter | None = None,
    http_client: httpx.Client | None = None,
    register_name: str = REGISTER_NAME,
) -> Path:
    output_dir = (
        Path(checkpoints_dir)
        if checkpoints_dir is not None
        else _repo_root() / config.checkpoints_dir
    )
    export = exporter if exporter is not None else _default_exporter
    try:
        gguf_path = Path(export(config.unsloth_hf_model, output_dir))
    except ExportError:
        raise
    except Exception as exc:
        raise ExportError(f"gguf export failed: {exc}") from exc
    if not gguf_path.is_file():
        raise ExportError(f"gguf export did not produce a file: {gguf_path}")

    modelfile = gguf_modelfile(gguf_path)
    sidecar = output_dir / "Modelfile"
    sidecar.write_text(modelfile, encoding="utf-8")

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    try:
        ollama.create_model(
            client,
            base_url=config.ollama_base_url,
            name=register_name,
            modelfile=modelfile,
        )
    except ClientError as exc:
        completed = subprocess.run(
            ["ollama", "create", register_name, "-f", str(sidecar)],
            check=False,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or str(exc)).strip()
            raise ExportError(f"{exc}; ollama create fallback failed: {detail}") from exc
    finally:
        if owns_client:
            client.close()
    return gguf_path


def main() -> int:
    config = load_config()
    try:
        path = export_and_register(config)
    except ExportError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(f"exported {path}")
    print(f"registered {REGISTER_NAME}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
