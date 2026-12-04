"""Celery application for Evidentia forensic workers.

Reuses the backend package (`app.core.config`) for configuration so the worker and
API share one source of truth. Tasks are autodiscovered from the ``tasks`` package.
"""

from __future__ import annotations

from celery import Celery

from app.core.config import settings
from app.core.logging import configure_logging

configure_logging()

celery = Celery(
    "evidentia",
    broker=settings.broker_url,
    backend=settings.result_backend,
    include=[
        "tasks.hashing",
        "tasks.network",
        "tasks.memory",
        "tasks.disk",
        "tasks.yara",
        "tasks.malware_scan",
        "tasks.report",
    ],
)

celery.conf.update(
    task_acks_late=True,                 # redeliver if a worker dies mid-task
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,        # fair dispatch for long forensic tasks
    task_track_started=True,
    task_time_limit=settings.ANALYSIS_JOB_TIMEOUT + 300,   # hard kill
    task_soft_time_limit=settings.ANALYSIS_JOB_TIMEOUT,    # raise SoftTimeLimitExceeded
    result_expires=60 * 60 * 24 * 7,
    timezone="UTC",
    task_default_queue="forensics",
)
