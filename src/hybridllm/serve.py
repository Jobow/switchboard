"""HTTP envelope for POST /route."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import FastAPI
from pydantic import BaseModel, Field

from hybridllm.config import HybridConfig, load_config
from hybridllm.router import RouterError, route_prompt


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
