"""Local KnowledgeOS API entry point.

This module only assembles the application: configuration, lifespan, CORS and
the HTTP routers. Business logic lives in the feature modules under
``backend/`` and the endpoint layer in ``backend/api/``.
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from .api import (
    chat,
    documents,
    evaluations,
    focus,
    folders,
    graph,
    habits,
    indexes,
    models,
    notes,
    system,
    tasks,
    workspace,
)
from .config import APP_VERSION
from .db import init_db
from .runtime import EXECUTOR


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    try:
        yield
    finally:
        EXECUTOR.shutdown(wait=False, cancel_futures=False)


app = FastAPI(title="Local KnowledgeOS API", version=APP_VERSION, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "KNOWLEDGEOS_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
    ],
    allow_credentials=True,
    allow_methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["*"],
)

for router_module in (
    system,
    models,
    documents,
    folders,
    indexes,
    evaluations,
    graph,
    chat,
    notes,
    tasks,
    focus,
    habits,
    workspace,
):
    app.include_router(router_module.router)

class _SpaStaticFiles(StaticFiles):
    """Serve built assets and fall back to index.html for client-side routes."""

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            full_path = scope.get("path", "")
            is_route = "." not in Path(path).name and scope.get("method") in ("GET", "HEAD")
            if exc.status_code == 404 and is_route and not full_path.startswith(("/api", "/docs", "/openapi")):
                return await super().get_response("index.html", scope)
            raise


# Standalone installs serve the built React app from the same origin. API
# routes above keep priority; development still uses Vite on port 5173.
_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    app.mount("/", _SpaStaticFiles(directory=str(_FRONTEND_DIST), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("backend.main:app", host="127.0.0.1", port=8000, reload=True)
