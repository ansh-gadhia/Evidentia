"""Job dispatch service.

The API never imports worker code. It validates per-module params, persists the
job, and hands off to Celery **by task name** over the shared broker. The worker
owns the implementation of those named tasks.
"""

from __future__ import annotations

import uuid

from celery import Celery
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.job import AnalysisJob, JobModule, JobStatus
from app.schemas.job import DEFAULT_ANALYZER, MODULE_PARAM_MODELS

# Producer-only Celery client (no task implementations registered here).
_celery = Celery("evidentia-api", broker=settings.broker_url, backend=settings.result_backend)
# Must match the worker's queue (worker/celery_app.py task_default_queue), otherwise
# tasks publish to the default "celery" queue and are never consumed.
_celery.conf.task_default_queue = "forensics"

# Maps a module to the named task the worker registers.
TASK_NAMES: dict[JobModule, str] = {
    JobModule.network: "tasks.network.run",
    JobModule.memory: "tasks.memory.run",
    JobModule.disk: "tasks.disk.run",
    JobModule.yara: "tasks.yara.run",
}

HASHING_TASK = "tasks.hashing.run"
REPORT_TASK = "tasks.report.render"
# Standalone static malware analysis — NOT a case/job module; its own subsystem.
MALWARE_SCAN_TASK = "tasks.malware_scan.run"
# Same engine, but the sample is first carved out of a case's disk image (icat).
MALWARE_SCAN_FROM_DISK_TASK = "tasks.malware_scan.run_from_disk"


DISK_EXTRACT_TASK = "tasks.disk.extract"
DISK_ISTAT_TASK = "tasks.disk.istat"
DISK_SEARCH_TASK = "tasks.disk.search"


def extract_disk_file(
    evidence_id: uuid.UUID, inode: str, offset: int | None, max_bytes: int, *, timeout: int = 120
) -> dict:
    """Synchronously extract one file's content from a disk image via the worker.

    The worker owns the forensic toolchain, so the API dispatches by name and waits
    on the result (FastAPI runs sync endpoints in a threadpool, so this does not
    block the event loop).
    """
    async_result = _celery.send_task(
        DISK_EXTRACT_TASK, args=[str(evidence_id), inode, offset, max_bytes]
    )
    return async_result.get(timeout=timeout)


def istat_disk_file(
    evidence_id: uuid.UUID, inode: str, offset: int | None, *, timeout: int = 120
) -> dict:
    """Synchronously fetch full TSK metadata (istat) for one file via the worker."""
    async_result = _celery.send_task(DISK_ISTAT_TASK, args=[str(evidence_id), inode, offset])
    return async_result.get(timeout=timeout)


def search_disk(
    evidence_id: uuid.UUID,
    query: str,
    mode: str,
    scope: str,
    offset: int | None,
    max_results: int,
    *,
    timeout: int = 600,
) -> dict:
    """Synchronously run a filename/content/regex search over a disk image."""
    async_result = _celery.send_task(
        DISK_SEARCH_TASK, args=[str(evidence_id), query, mode, scope, offset, max_results]
    )
    return async_result.get(timeout=timeout)


NET_PACKETS_TASK = "tasks.network.packets"
NET_DETAIL_TASK = "tasks.network.packet_detail"
NET_FOLLOW_TASK = "tasks.network.follow"
NET_EXPORT_TASK = "tasks.network.export"


def net_packets(
    evidence_id: uuid.UUID, display_filter: str, columns: list[str] | None,
    limit: int, *, timeout: int = 300,
) -> dict:
    """Filtered Wireshark-style packet list (real tshark display filter + columns)."""
    return _celery.send_task(
        NET_PACKETS_TASK, args=[str(evidence_id), display_filter, columns, limit]
    ).get(timeout=timeout)


def net_packet_detail(evidence_id: uuid.UUID, number: int, *, timeout: int = 120) -> dict:
    """Full per-packet dissection tree."""
    return _celery.send_task(NET_DETAIL_TASK, args=[str(evidence_id), number]).get(timeout=timeout)


def net_follow(evidence_id: uuid.UUID, proto: str, stream: int, *, timeout: int = 120) -> dict:
    """Reassembled Follow-Stream conversation."""
    return _celery.send_task(NET_FOLLOW_TASK, args=[str(evidence_id), proto, stream]).get(timeout=timeout)


def net_export(evidence_id: uuid.UUID, proto: str, *, timeout: int = 300) -> dict:
    """Exported transferred objects/artifacts."""
    return _celery.send_task(NET_EXPORT_TASK, args=[str(evidence_id), proto]).get(timeout=timeout)


MEMORY_PLUGIN_TASK = "tasks.memory.run_plugin"


def run_memory_plugin(
    evidence_id: uuid.UUID, plugin: str, pid: int | None, *, timeout: int = 600
) -> dict:
    """Synchronously run an arbitrary Volatility plugin on demand via the worker."""
    async_result = _celery.send_task(MEMORY_PLUGIN_TASK, args=[str(evidence_id), plugin, pid])
    return async_result.get(timeout=timeout)


def enqueue_hashing(evidence_id: uuid.UUID) -> str:
    """Dispatch the evidence hashing + verification task; return the Celery task id."""
    return _celery.send_task(HASHING_TASK, args=[str(evidence_id)]).id


def enqueue_report(report_id: uuid.UUID) -> str:
    """Dispatch the report rendering task; return the Celery task id."""
    return _celery.send_task(REPORT_TASK, args=[str(report_id)]).id


def enqueue_malware_scan(scan_id: uuid.UUID) -> str:
    """Dispatch a standalone static malware-analysis scan; return the Celery task id."""
    return _celery.send_task(MALWARE_SCAN_TASK, args=[str(scan_id)]).id


def enqueue_malware_scan_from_disk(
    scan_id: uuid.UUID, evidence_id: uuid.UUID, inode: str, offset: int | None
) -> str:
    """Dispatch a malware scan whose sample is carved from a case's disk image."""
    return _celery.send_task(
        MALWARE_SCAN_FROM_DISK_TASK, args=[str(scan_id), str(evidence_id), inode, offset]
    ).id


def validate_params(module: JobModule, params: dict) -> dict:
    """Validate raw params against the module's typed model; return normalized dict."""
    model = MODULE_PARAM_MODELS[module]
    return model.model_validate(params).model_dump(mode="json")


def create_and_dispatch(
    db: Session,
    *,
    case_id: uuid.UUID,
    evidence_id: uuid.UUID,
    module: JobModule,
    raw_params: dict,
    created_by: uuid.UUID,
) -> AnalysisJob:
    params = validate_params(module, raw_params)
    job = AnalysisJob(
        evidence_id=evidence_id,
        case_id=case_id,
        module=module,
        analyzer=DEFAULT_ANALYZER[module],
        params=params,
        status=JobStatus.queued,
        created_by=created_by,
    )
    db.add(job)
    db.flush()  # assign job.id before dispatch

    async_result = _celery.send_task(TASK_NAMES[module], args=[str(job.id)])
    job.celery_task_id = async_result.id
    db.flush()
    return job


def request_cancel(job: AnalysisJob) -> None:
    """Signal Celery to revoke/terminate a running task."""
    if job.celery_task_id:
        request_cancel_by_task_id(job.celery_task_id)


def request_cancel_by_task_id(task_id: str) -> None:
    """Signal Celery to revoke/terminate a task by its id (used by standalone scans)."""
    _celery.control.revoke(task_id, terminate=True, signal="SIGTERM")
