"""Aggregate router for API v1."""

from fastapi import APIRouter

from app.api.v1.endpoints import (
    auth,
    cases,
    evidence,
    findings,
    health,
    jobs,
    malware,
    reports,
    roles,
    sessions,
    settings,
    users,
    yara_rules,
)

api_router = APIRouter()
api_router.include_router(health.router, prefix="/health", tags=["system"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(users.router, prefix="/users", tags=["users"])
api_router.include_router(roles.router, prefix="/roles", tags=["roles"])
api_router.include_router(sessions.router)
api_router.include_router(cases.router, prefix="/cases", tags=["cases"])
api_router.include_router(evidence.router, tags=["evidence"])
api_router.include_router(jobs.router, prefix="/jobs", tags=["jobs"])
api_router.include_router(findings.router, tags=["findings"])
api_router.include_router(malware.router)
api_router.include_router(reports.router, tags=["reports"])
api_router.include_router(settings.router)
api_router.include_router(yara_rules.router)
