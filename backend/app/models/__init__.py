"""ORM models.

Importing this package registers every model on ``Base.metadata`` so Alembic
autogeneration and ``create_all`` see the full schema.
"""

from app.models.audit import AuditLog
from app.models.case import Case, CaseMember, CaseStatus, Note
from app.models.evidence import (
    CustodyEvent,
    Evidence,
    EvidenceStatus,
    EvidenceType,
)
from app.models.finding import Finding, Indicator, Severity
from app.models.job import AnalysisJob, JobModule, JobStatus
from app.models.malware_scan import MalwareScan, MalwareScanStatus
from app.models.report import Report, ReportFormat, ReportStatus
from app.models.session import UserSession
from app.models.setting import Setting
from app.models.user import Role, User, user_roles
from app.models.yara import CustomRule

__all__ = [
    "AnalysisJob",
    "AuditLog",
    "Case",
    "CaseMember",
    "CaseStatus",
    "CustodyEvent",
    "CustomRule",
    "Evidence",
    "EvidenceStatus",
    "EvidenceType",
    "Finding",
    "Indicator",
    "JobModule",
    "JobStatus",
    "MalwareScan",
    "MalwareScanStatus",
    "Note",
    "Report",
    "ReportFormat",
    "ReportStatus",
    "Role",
    "Setting",
    "Severity",
    "User",
    "UserSession",
    "user_roles",
]
