"""HTTP envelope for POST /route plus a minimal local chat UI."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from hybridllm.config import HybridConfig, load_config
from hybridllm.router import RouterError, route_prompt

CHAT_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>hybridllm</title>
  <style>
    :root { color-scheme: light; font-family: Georgia, "Times New Roman", serif; }
    body { margin: 0; background: #f3efe6; color: #1c1914; }
    main { max-width: 42rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
    h1 { font-size: 1.75rem; margin: 0 0 0.35rem; letter-spacing: 0.02em; }
    p.lead { margin: 0 0 1.25rem; color: #5a5348; }
    label { display: block; font-size: 0.85rem; margin-bottom: 0.35rem; }
    textarea, select, button {
      font: inherit; width: 100%; box-sizing: border-box;
    }
    textarea {
      min-height: 8rem; padding: 0.75rem; border: 1px solid #c9c0b0;
      background: #fffdf8; resize: vertical;
    }
    .row { display: flex; gap: 0.75rem; align-items: end; margin: 0.75rem 0 1rem; }
    .row > div { flex: 1; }
    button {
      width: auto; padding: 0.65rem 1.1rem; border: 0; background: #1c1914;
      color: #f3efe6; cursor: pointer;
    }
    button:disabled { opacity: 0.5; cursor: wait; }
    pre {
      white-space: pre-wrap; word-break: break-word; background: #fffdf8;
      border: 1px solid #c9c0b0; padding: 0.9rem; min-height: 6rem;
    }
    .meta { color: #5a5348; font-size: 0.85rem; margin-top: 0.5rem; }
    .error { color: #8a1f1f; }
  </style>
</head>
<body>
  <main>
    <h1>hybridllm</h1>
    <p class="lead">Local router. Type a prompt and send.</p>
    <label for="prompt">Prompt</label>
    <textarea id="prompt" autofocus></textarea>
    <div class="row">
      <div>
        <label for="route">Route</label>
        <select id="route">
          <option value="auto">auto</option>
          <option value="ollama">ollama</option>
          <option value="cloud">cloud</option>
        </select>
      </div>
      <button id="send" type="button">Send</button>
    </div>
    <label for="answer">Answer</label>
    <pre id="answer"></pre>
    <p id="meta" class="meta"></p>
  </main>
  <script>
    const promptEl = document.getElementById("prompt");
    const routeEl = document.getElementById("route");
    const sendEl = document.getElementById("send");
    const answerEl = document.getElementById("answer");
    const metaEl = document.getElementById("meta");

    async function send() {
      const prompt = promptEl.value.trim();
      if (!prompt) return;
      sendEl.disabled = true;
      answerEl.textContent = "";
      metaEl.textContent = "Waiting…";
      metaEl.className = "meta";
      try {
        const res = await fetch("/route", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, route: routeEl.value }),
        });
        const body = await res.json();
        if (!body.success) {
          answerEl.textContent = "";
          metaEl.textContent = body.error || "Request failed";
          metaEl.className = "meta error";
          return;
        }
        const data = body.data;
        answerEl.textContent = data.response;
        metaEl.textContent =
          "Routing: " + data.route + ", " + data.model +
          " · Tokens: prompt " + data.prompt_tokens +
          ", completion " + data.completion_tokens +
          ", latency " + Number(data.latency_ms).toFixed(1) + " ms";
      } catch (err) {
        metaEl.textContent = String(err);
        metaEl.className = "meta error";
      } finally {
        sendEl.disabled = false;
      }
    }

    sendEl.addEventListener("click", send);
    promptEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        send();
      }
    });
  </script>
</body>
</html>
"""


class RouteRequest(BaseModel):
    prompt: str = Field(min_length=1)
    route: str = "auto"


def create_app(
    *,
    config: HybridConfig | None = None,
    http_client: httpx.Client | None = None,
) -> FastAPI:
    settings = config if config is not None else load_config()
    app = FastAPI(title="hybridllm")

    @app.get("/", response_class=HTMLResponse)
    def chat_ui() -> str:
        return CHAT_PAGE

    @app.post("/route")
    def route(body: RouteRequest) -> dict[str, Any]:
        try:
            result = route_prompt(
                body.prompt,
                route=body.route,
                config=settings,
                http_client=http_client,
            )
        except (RouterError, ValueError) as exc:
            return {"success": False, "data": None, "error": str(exc)}
        return {"success": True, "data": result.as_dict(), "error": None}

    return app
