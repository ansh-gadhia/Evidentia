"""Centralized application configuration (12-factor, Pydantic settings).

All configuration is sourced from environment variables (or a local ``.env`` in
development). Precedence: real env vars > ``.env`` > defaults defined here.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    # ── General ──────────────────────────────────────────────────────────--
    CYBERFORENSICS_ENV: Literal["development", "staging", "production"] = "development"
    CYBERFORENSICS_PROJECT_NAME: str = "Evidentia"
    LOG_LEVEL: str = "INFO"
    API_V1_PREFIX: str = "/api/v1"

    # ── CORS ──────────────────────────────────────────────────────────────-
    BACKEND_CORS_ORIGINS: str = "http://localhost:5173"

    # ── Security ─────────────────────────────────────────────────────────--
    SECRET_KEY: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    # A session with activity in the last N minutes is shown as "active" (else
    # "inactive"). Purely a display threshold — it does not end the session.
    SESSION_IDLE_MINUTES: int = 15
    # Minimum gap between last-seen writes, so a busy session doesn't write on
    # every request (one UPDATE per this many seconds at most).
    SESSION_TOUCH_SECONDS: int = 60
    # Plain str (not EmailStr): the appliance uses internal *.local addresses,
    # which email-validator rejects as reserved/special-use TLDs.
    FIRST_SUPERUSER_EMAIL: str = "admin@evidentia.local"
    FIRST_SUPERUSER_PASSWORD: str = "ChangeMe!123"

    # ── PostgreSQL ──────────────────────────────────────────────────────--
    POSTGRES_HOST: str = "postgres"
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = "evidentia"
    POSTGRES_PASSWORD: str = "evidentia"
    POSTGRES_DB: str = "evidentia"

    # ── Redis / Celery ───────────────────────────────────────────────────--
    REDIS_HOST: str = "redis"
    REDIS_PORT: int = 6379
    REDIS_PASSWORD: str = "evidentia"
    CELERY_BROKER_URL: str | None = None
    CELERY_RESULT_BACKEND: str | None = None

    # ── Storage ──────────────────────────────────────────────────────────--
    STORAGE_ROOT: str = "/data/storage"
    EVIDENCE_DIR: str = "/data/storage/evidence"
    ARTIFACTS_DIR: str = "/data/storage/artifacts"
    REPORTS_DIR: str = "/data/storage/reports"
    # Standalone static malware-analysis samples (a dashboard module, not case evidence).
    MALWARE_DIR: str = "/data/storage/malware"
    UPLOAD_CHUNK_SIZE: int = 8 * 1024 * 1024
    MAX_EVIDENCE_SIZE: int = 512 * 1024 * 1024 * 1024  # 512 GiB
    # A malware sample is inspected in memory by the worker, so it is capped well
    # below evidence images. Hostile-input safety, not a forensic-imaging path.
    MAX_MALWARE_SAMPLE_SIZE: int = 256 * 1024 * 1024  # 256 MiB

    # ── Forensic tooling (paths inside the worker container) ─────────────--
    VOLATILITY_BIN: str = "vol"
    # Persist Volatility's symbol/ISF cache on a volume so kernel symbols (notably
    # downloaded Windows PDBs) are resolved once, not re-fetched on every plugin run.
    VOLATILITY_CACHE_DIR: str = "/data/storage/artifacts/_volcache"
    # Plugins a single memory job runs in parallel. Each is its own process, so this
    # cuts wall-clock at the cost of RAM/CPU; lower it on memory-constrained workers.
    MEMORY_PLUGIN_CONCURRENCY: int = 4
    TSHARK_BIN: str = "tshark"
    TSK_BIN_DIR: str = "/usr/bin"
    YARA_BIN: str = "yara"
    YARA_RULES_DIR: str = "/data/storage/yara-rules"
    # Built-in rules ship with the worker image (and repo); custom rules live in the DB.
    BUILTIN_YARA_DIR: str = "/app/yara_rules/builtin"

    # ── Analysis ─────────────────────────────────────────────────────────--
    ANALYSIS_JOB_TIMEOUT: int = 7200
    # Hard wall-clock limit (seconds) for a report render job.
    REPORT_RENDER_TIMEOUT: int = 600

    # ── Derived properties ───────────────────────────────────────────────--
    @computed_field  # type: ignore[prop-decorator]
    @property
    def DATABASE_URL(self) -> str:
        return (
            f"postgresql+psycopg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @computed_field  # type: ignore[prop-decorator]
    @property
    def redis_url(self) -> str:
        return f"redis://:{self.REDIS_PASSWORD}@{self.REDIS_HOST}:{self.REDIS_PORT}"

    @computed_field  # type: ignore[prop-decorator]
    @property
    def broker_url(self) -> str:
        return self.CELERY_BROKER_URL or f"{self.redis_url}/0"

    @computed_field  # type: ignore[prop-decorator]
    @property
    def result_backend(self) -> str:
        return self.CELERY_RESULT_BACKEND or f"{self.redis_url}/1"

    @computed_field  # type: ignore[prop-decorator]
    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.BACKEND_CORS_ORIGINS.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.CYBERFORENSICS_ENV == "production"


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance (constructed once per process)."""
    return Settings()


settings = get_settings()
