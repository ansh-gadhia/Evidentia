"""FastAPI application factory.

Wires middleware (request-id correlation, CORS, security headers), exception
handlers (RFC 7807), and the versioned API router.
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.v1.router import api_router
from app.core.config import settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging, get_logger

logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):  # noqa: ANN201
    configure_logging()
    logger.info("evidentia.startup", env=settings.CYBERFORENSICS_ENV, version=__version__)
    yield
    logger.info("evidentia.shutdown")


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.CYBERFORENSICS_PROJECT_NAME,
        version=__version__,
        description="Evidentia — The Forensics Suite · REST API · by Virtual Galaxy",
        openapi_url=f"{settings.API_V1_PREFIX}/openapi.json",
        docs_url=f"{settings.API_V1_PREFIX}/docs",
        redoc_url=f"{settings.API_V1_PREFIX}/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )

    @app.middleware("http")
    async def request_context(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        request_id = request.headers.get("X-Request-ID", f"req_{uuid.uuid4().hex}")
        request.state.request_id = request_id
        structlog.contextvars.bind_contextvars(request_id=request_id, path=request.url.path)
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        # Baseline security headers (Nginx adds HSTS/CSP at the edge in prod).
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        structlog.contextvars.clear_contextvars()
        return response

    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @app.get("/version", tags=["system"])
    def version() -> dict[str, str]:
        return {"name": settings.CYBERFORENSICS_PROJECT_NAME, "version": __version__, "env": settings.CYBERFORENSICS_ENV}

    return app


app = create_app()
