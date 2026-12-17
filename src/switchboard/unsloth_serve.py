"""OpenAI-compatible Unsloth inference server. Torch is imported only when loading."""

from __future__ import annotations

import sys
from typing import Any, Callable, Protocol
from urllib.parse import urlparse

from fastapi import FastAPI
from pydantic import BaseModel, Field

from switchboard.config import SwitchboardConfig, load_config

DEFAULT_MAX_TOKENS = 64
Loader = Callable[..., tuple[Any, Any]]


class ServeError(RuntimeError):
    """Raised when the Unsloth model cannot be loaded for serving."""


class ChatRuntime(Protocol):
    model_id: str

    def generate(
        self, messages: list[dict[str, str]], max_tokens: int
    ) -> tuple[str, int, int]:
        """Return response text, prompt tokens, and completion tokens."""


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    model: str | None = None
    messages: list[ChatMessage] = Field(default_factory=list)
    max_tokens: int = DEFAULT_MAX_TOKENS


class UnslothRuntime:
    def __init__(self, model: Any, tokenizer: Any, model_id: str) -> None:
        self._model = model
        self._tokenizer = tokenizer
        self.model_id = model_id

    def generate(
        self, messages: list[dict[str, str]], max_tokens: int
    ) -> tuple[str, int, int]:
        tokenizer = self._tokenizer
        prompt = tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = tokenizer(prompt, return_tensors="pt")
        device = getattr(self._model, "device", None)
        if device is not None:
            inputs = {key: value.to(device) for key, value in inputs.items()}
        prompt_tokens = int(inputs["input_ids"].shape[-1])
        outputs = self._model.generate(
            **inputs,
            max_new_tokens=max_tokens,
            use_cache=True,
        )
        new_tokens = outputs[0][prompt_tokens:]
        text = tokenizer.decode(new_tokens, skip_special_tokens=True).strip()
        if not text:
            raise ServeError("unsloth generate returned an empty response")
        return text, prompt_tokens, int(new_tokens.shape[-1])


def bind_address(base_url: str) -> tuple[str, int]:
    parsed = urlparse(base_url)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or 8008
    return host, port


def _default_loader(**kwargs: Any) -> tuple[Any, Any]:
    from unsloth import FastLanguageModel

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=kwargs["model_name"],
        max_seq_length=kwargs["max_seq_length"],
        dtype=None,
        load_in_4bit=kwargs["load_in_4bit"],
    )
    FastLanguageModel.for_inference(model)
    return model, tokenizer


def load_runtime(
    config: SwitchboardConfig,
    *,
    loader: Loader | None = None,
) -> UnslothRuntime:
    load = loader if loader is not None else _default_loader
    try:
        model, tokenizer = load(
            model_name=config.unsloth_hf_model,
            max_seq_length=config.unsloth_max_seq_length,
            load_in_4bit=config.unsloth_load_in_4bit,
        )
    except Exception as exc:
        raise ServeError(f"unsloth model load failed: {exc}") from exc
    return UnslothRuntime(model, tokenizer, config.unsloth_model)


def create_app(*, runtime: ChatRuntime, config: SwitchboardConfig) -> FastAPI:
    app = FastAPI(title="switchboard-unsloth")

    @app.get("/v1/models")
    def models() -> dict[str, Any]:
        return {
            "object": "list",
            "data": [{"id": config.unsloth_model, "object": "model"}],
        }

    @app.post("/v1/chat/completions")
    def chat(body: ChatRequest) -> dict[str, Any]:
        if not body.messages:
            from fastapi.responses import JSONResponse

            return JSONResponse(
                status_code=400,
                content={"error": "messages must not be empty"},
            )
        messages = [{"role": item.role, "content": item.content} for item in body.messages]
        max_tokens = body.max_tokens if body.max_tokens > 0 else DEFAULT_MAX_TOKENS
        try:
            text, prompt_tokens, completion_tokens = runtime.generate(messages, max_tokens)
        except Exception as exc:
            from fastapi.responses import JSONResponse

            return JSONResponse(
                status_code=500,
                content={"error": f"unsloth generate failed: {exc}"},
            )
        return {
            "id": "chatcmpl-switchboard",
            "object": "chat.completion",
            "model": config.unsloth_model,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": text},
                    "finish_reason": "stop",
                }
            ],
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
            },
        }

    return app


def main() -> int:
    import uvicorn

    config = load_config()
    host, port = bind_address(config.unsloth_base_url)
    try:
        runtime = load_runtime(config)
    except ServeError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    app = create_app(runtime=runtime, config=config)
    uvicorn.run(app, host=host, port=port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
