"""Application exceptions and RFC 7807 problem-detail handlers."""

from __future__ import annotations

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

PROBLEM_BASE = "https://evidentia.local/errors"
CONTENT_TYPE = "application/problem+json"


class EvidentiaError(Exception):
    """Base for domain errors mapped to RFC 7807 responses."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_type = "error"
    title = "Request error"

    def __init__(self, detail: str | None = None) -> None:
        self.detail = detail or self.title
        super().__init__(self.detail)


class NotFoundError(EvidentiaError):
    status_code = status.HTTP_404_NOT_FOUND
    error_type = "not-found"
    title = "Resource not found"


class PermissionDeniedError(EvidentiaError):
    status_code = status.HTTP_403_FORBIDDEN
    error_type = "permission-denied"
    title = "Permission denied"


class ConflictError(EvidentiaError):
    status_code = status.HTTP_409_CONFLICT
    error_type = "conflict"
    title = "Conflict"


class AuthenticationError(EvidentiaError):
    status_code = status.HTTP_401_UNAUTHORIZED
    error_type = "authentication"
    title = "Authentication failed"


def _problem(
    *,
    status_code: int,
    error_type: str,
    title: str,
    detail: str,
    request: Request,
    errors: list[dict] | None = None,
) -> JSONResponse:
    body: dict = {
        "type": f"{PROBLEM_BASE}/{error_type}",
        "title": title,
        "status": status_code,
        "detail": detail,
        "instance": str(request.url.path),
        "request_id": getattr(request.state, "request_id", None),
    }
    if errors:
        body["errors"] = errors
    return JSONResponse(status_code=status_code, content=body, media_type=CONTENT_TYPE)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(EvidentiaError)
    async def _evidentia(request: Request, exc: EvidentiaError) -> JSONResponse:
        return _problem(
            status_code=exc.status_code,
            error_type=exc.error_type,
            title=exc.title,
            detail=exc.detail,
            request=request,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return _problem(
            status_code=exc.status_code,
            error_type="http",
            title=str(exc.detail),
            detail=str(exc.detail),
            request=request,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]}
            for e in exc.errors()
        ]
        return _problem(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            error_type="validation",
            title="Validation failed",
            detail="One or more fields are invalid.",
            request=request,
            errors=errors,
        )
