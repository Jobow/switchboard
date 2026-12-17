"""One-shot cloud chat probe. Prints status codes only; redacts key material."""

from __future__ import annotations

import httpx

from switchboard.clients import openai_compat
from switchboard.config import load_config


def main() -> None:
    cfg = load_config()
    key = cfg.cloud_api_key or ""
    print("cloud_configured", cfg.cloud_configured)
    print("cloud_base", cfg.cloud_base_url)
    print("cloud_model", cfg.cloud_model)
    print("key_len", len(key), "prefix", (key[:4] + "…") if key else "(empty)")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    models = openai_compat.models_url(cfg.cloud_base_url)
    chat = openai_compat.chat_completions_url(cfg.cloud_base_url)
    print("models_url", models)
    print("chat_url", chat)
    with httpx.Client(timeout=30.0) as client:
        try:
            response = client.get(models, headers=headers)
            print("models_status", response.status_code)
            print("models_body", response.text[:400])
        except Exception as exc:  # noqa: BLE001
            print("models_err", type(exc).__name__, str(exc)[:300])
        payload = {
            "model": cfg.cloud_model,
            "messages": [{"role": "user", "content": "Say hi in three words."}],
            "max_tokens": 16,
        }
        try:
            response = client.post(chat, headers=headers, json=payload)
            print("chat_status", response.status_code)
            print("chat_body", response.text[:600])
        except Exception as exc:  # noqa: BLE001
            print("chat_err", type(exc).__name__, str(exc)[:300])


if __name__ == "__main__":
    main()
