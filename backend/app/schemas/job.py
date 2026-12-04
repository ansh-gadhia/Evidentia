"""Analysis-job schemas, including per-module parameter models.

Each module declares a typed params model. ``POST /jobs`` validates the incoming
``params`` against the model selected by ``module`` before dispatch — this is the
command-injection firewall at the API boundary.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.job import JobModule, JobStatus
from app.schemas.common import ORMModel


class NetworkParams(BaseModel):
    # TShark capabilities to run for this job.
    extract: list[Literal["conversations", "dns", "http", "tls", "iocs"]] = [
        "conversations",
        "dns",
        "http",
        "tls",
        "iocs",
    ]
    bpf_filter: str | None = Field(default=None, max_length=512)


class MemoryParams(BaseModel):
    os: Literal["windows", "linux", "mac", "auto"] = "auto"
    plugins: list[str] = ["pslist", "pstree", "netscan", "cmdline", "malfind"]


class DiskParams(BaseModel):
    partition_offset: int | None = Field(default=None, ge=0)
    list_deleted: bool = True
    build_timeline: bool = True
    path: str | None = Field(default=None, max_length=1024)


class YaraParams(BaseModel):
    rulesets: list[str] = ["builtin"]
    custom_rule_ids: list[uuid.UUID] = []
    recursive: bool = True


MODULE_PARAM_MODELS: dict[JobModule, type[BaseModel]] = {
    JobModule.network: NetworkParams,
    JobModule.memory: MemoryParams,
    JobModule.disk: DiskParams,
    JobModule.yara: YaraParams,
}

DEFAULT_ANALYZER: dict[JobModule, str] = {
    JobModule.network: "tshark",
    JobModule.memory: "volatility3",
    JobModule.disk: "tsk",
    JobModule.yara: "yara",
}


class JobCreate(BaseModel):
    evidence_id: uuid.UUID
    module: JobModule
    params: dict = {}


class JobRead(ORMModel):
    id: uuid.UUID
    evidence_id: uuid.UUID
    case_id: uuid.UUID
    module: JobModule
    analyzer: str
    status: JobStatus
    progress: int
    error: str | None = None
    params: dict
    started_at: datetime | None = None
    finished_at: datetime | None = None
    created_at: datetime
