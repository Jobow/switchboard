"""Command line for the host-only hybrid router."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Sequence

import httpx

from hybridllm.clients import ollama
from hybridllm.config import HybridConfig, load_config
from hybridllm.result import ClientError
from hybridllm.router import RouterError, route_prompt
from hybridllm.serve import create_app

REPO_ROOT = Path(__file__).resolve().parents[2]


def _probe_ollama(client: httpx.Client, config: HybridConfig) -> tuple[bool, str]:
    try:
        names = ollama.list_models(client, base_url=config.ollama_base_url)
    except ClientError as exc:
        return False, str(exc)
    listed = ", ".join(names) if names else "no models"
    return True, listed


def _probe_unsloth(client: httpx.Client, config: HybridConfig) -> tuple[bool, str]:
    url = f"{config.unsloth_base_url.rstrip('/')}/v1/models"
    try:
        response = client.get(url, timeout=5.0)
        response.raise_for_status()
    except httpx.HTTPError as exc:
        return False, str(exc)
    return True, "reachable"


def _print_result(result_dict: dict[str, Any]) -> None:
    print(json.dumps(result_dict, ensure_ascii=False))


def cmd_doctor(config: HybridConfig, client: httpx.Client) -> int:
    ollama_up, ollama_detail = _probe_ollama(client, config)
    unsloth_up, unsloth_detail = _probe_unsloth(client, config)
    print(f"ollama: {'up' if ollama_up else 'down'} ({ollama_detail})")
    print(f"unsloth: {'up' if unsloth_up else 'down'} ({unsloth_detail})")
    print(f"local_backend: {config.local_backend}")
    return 0 if ollama_up or unsloth_up else 1


def cmd_once(
    prompt: str,
    route: str,
    config: HybridConfig,
    client: httpx.Client,
    runs_dir: Path | None,
) -> int:
    try:
        result = route_prompt(
            prompt,
            route=route,
            config=config,
            http_client=client,
            runs_dir=runs_dir,
        )
    except (RouterError, ValueError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    _print_result(result.as_dict())
    return 0


def cmd_batch(
    path: Path,
    route: str,
    config: HybridConfig,
    client: httpx.Client,
    runs_dir: Path | None,
) -> int:
    if not path.is_file():
        print(f"batch file not found: {path}", file=sys.stderr)
        return 1
    exit_code = 0
    for line_no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            payload = json.loads(line)
            prompt = payload["prompt"] if isinstance(payload, dict) else str(payload)
        except (json.JSONDecodeError, KeyError, TypeError):
            prompt = line
        code = cmd_once(str(prompt), route, config, client, runs_dir)
        if code != 0:
            print(f"batch failed at line {line_no}", file=sys.stderr)
            exit_code = code
    return exit_code


def cmd_serve(config: HybridConfig, client: httpx.Client) -> int:
    import uvicorn

    app = create_app(config=config, http_client=client)
    uvicorn.run(app, host=config.router_host, port=config.router_port)
    return 0


def cmd_models_register(config: HybridConfig, client: httpx.Client) -> int:
    modelfile_path = REPO_ROOT / config.modelfile
    if not modelfile_path.is_file():
        print(f"Modelfile not found: {modelfile_path}", file=sys.stderr)
        return 1
    try:
        ollama.create_model(
            client,
            base_url=config.ollama_base_url,
            name=config.ollama_model,
            modelfile=modelfile_path.read_text(encoding="utf-8"),
        )
    except ClientError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(f"registered {config.ollama_model}")
    return 0


def cmd_local_stop(config: HybridConfig, client: httpx.Client) -> int:
    try:
        ollama.unload_model(
            client,
            base_url=config.ollama_base_url,
            model=config.ollama_model,
        )
    except ClientError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(f"unloaded {config.ollama_model}")
    return 0


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="hybridllm")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("doctor", help="Report whether Ollama and Unsloth are reachable")

    once = sub.add_parser("once", help="Route one prompt")
    once.add_argument("prompt")
    once.add_argument("--route", default="auto", choices=["auto", "ollama", "unsloth", "cloud"])

    batch = sub.add_parser("batch", help="Route prompts from a JSONL file")
    batch.add_argument("path")
    batch.add_argument("--route", default="auto", choices=["auto", "ollama", "unsloth", "cloud"])

    sub.add_parser("serve", help="Serve POST /route")

    models = sub.add_parser("models", help="Ollama model commands")
    models_sub = models.add_subparsers(dest="models_command", required=True)
    models_sub.add_parser("register", help="Create the configured Ollama model from models/Modelfile")

    local = sub.add_parser("local", help="Local GPU commands")
    local_sub = local.add_subparsers(dest="local_command", required=True)
    local_sub.add_parser("stop", help="Unload the configured Ollama model")
    return parser


def main(
    argv: Sequence[str] | None = None,
    *,
    config: HybridConfig | None = None,
    http_client: httpx.Client | None = None,
    runs_dir: Path | str | None = None,
) -> int:
    parser = _build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    settings = config if config is not None else load_config()
    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.Client()
    log_dir = Path(runs_dir) if runs_dir is not None else None
    try:
        if args.command == "doctor":
            return cmd_doctor(settings, client)
        if args.command == "once":
            return cmd_once(args.prompt, args.route, settings, client, log_dir)
        if args.command == "batch":
            return cmd_batch(Path(args.path), args.route, settings, client, log_dir)
        if args.command == "serve":
            return cmd_serve(settings, client)
        if args.command == "models" and args.models_command == "register":
            return cmd_models_register(settings, client)
        if args.command == "local" and args.local_command == "stop":
            return cmd_local_stop(settings, client)
        parser.error(f"unknown command: {args.command}")
        return 2
    finally:
        if owns_client:
            client.close()


def run() -> None:
    raise SystemExit(main())
