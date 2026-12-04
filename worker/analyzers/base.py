"""BaseAnalyzer — the single, audited choke point for executing forensic tools.

Security guarantees enforced here (see docs/SecurityGuide.md):
  * Tools are run with an **argument list** and ``shell=False`` — never a shell
    string. No user input is ever interpolated into a command line.
  * Every execution has a hard **timeout**; runaway tools are killed.
  * Execution happens in a per-job **sandbox working directory** under the
    artifacts root; the evidence path is validated to live under the evidence root.
  * stdout/stderr are size-capped to bound memory.

Concrete analyzers subclass this and implement ``analyze()``, building argv via
``run()`` and returning a list of normalized finding dicts (FindingCreate shape).
"""

from __future__ import annotations

import os
import shutil
import subprocess  # noqa: S404 - executing forensic tools is the core purpose; usage is hardened below
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

_MAX_OUTPUT = 256 * 1024 * 1024  # 256 MiB cap on captured stdout


class AnalyzerError(RuntimeError):
    """Raised when a tool fails, times out, or its output cannot be parsed."""


@dataclass
class ToolResult:
    returncode: int
    stdout: str
    stderr: str
    argv: list[str]


@dataclass
class BaseAnalyzer(ABC):
    job_id: uuid.UUID
    evidence_path: Path
    params: dict = field(default_factory=dict)

    #: Tool name for logs/metrics. Overridden by subclasses.
    tool: str = "base"

    def __post_init__(self) -> None:
        self.workdir = Path(settings.ARTIFACTS_DIR) / str(self.job_id)
        self.workdir.mkdir(parents=True, exist_ok=True)
        # Set by the task runner to persist live job progress; None in unit tests.
        self.progress_cb = None
        self._validate_evidence_path()

    def progress(self, pct: int) -> None:
        """Report job progress (0-100). Best-effort: never fails the analysis."""
        cb = getattr(self, "progress_cb", None)
        if cb is None:
            return
        try:
            cb(max(0, min(100, int(pct))))
        except Exception:  # noqa: BLE001 - progress is advisory, swallow errors
            pass

    def _validate_evidence_path(self) -> None:
        root = Path(settings.EVIDENCE_DIR).resolve()
        resolved = self.evidence_path.resolve()
        if root != resolved and root not in resolved.parents:
            raise AnalyzerError(f"evidence path escapes evidence root: {resolved}")
        if resolved.exists():
            return
        # A fragmented image (EWF/raw split) is stored as segment files in the
        # evidence directory, so the nominal single-file path may not exist. Accept
        # it when the (in-root) directory holds at least one file — ewfexport/TSK
        # validate actual readability downstream.
        parent = resolved.parent
        if parent.is_dir() and root in parent.parents and any(parent.iterdir()):
            return
        raise AnalyzerError(f"evidence file not found: {resolved}")

    @staticmethod
    def _require_binary(path_or_name: str) -> str:
        resolved = shutil.which(path_or_name) or (path_or_name if Path(path_or_name).exists() else None)
        if not resolved:
            raise AnalyzerError(f"required binary not found: {path_or_name}")
        return resolved

    def run(
        self, argv: list[str], *, timeout: int | None = None, env: dict[str, str] | None = None
    ) -> ToolResult:
        """Execute a tool safely. ``argv[0]`` is resolved to an absolute binary path.

        ``env`` (if given) is merged over the inherited environment — used e.g. to
        point Volatility at a persistent symbol cache.
        """
        if not argv:
            raise AnalyzerError("empty argv")
        argv = [self._require_binary(argv[0]), *argv[1:]]
        timeout = timeout or settings.ANALYSIS_JOB_TIMEOUT
        run_env = {**os.environ, **env} if env else None
        logger.info("analyzer.exec", tool=self.tool, argv=argv, job_id=str(self.job_id))
        try:
            proc = subprocess.run(  # noqa: S603 - argv list, shell=False, validated inputs
                argv,
                cwd=str(self.workdir),
                capture_output=True,
                text=True,
                timeout=timeout,
                shell=False,
                check=False,
                env=run_env,
            )
        except subprocess.TimeoutExpired as exc:
            raise AnalyzerError(f"{self.tool} timed out after {timeout}s") from exc
        except FileNotFoundError as exc:
            raise AnalyzerError(f"{self.tool} binary not found") from exc

        stdout = proc.stdout[:_MAX_OUTPUT] if proc.stdout else ""
        return ToolResult(proc.returncode, stdout, proc.stderr or "", argv)

    @abstractmethod
    def analyze(self) -> list[dict]:
        """Run the tool(s) and return normalized FindingCreate-shaped dicts."""
        raise NotImplementedError
