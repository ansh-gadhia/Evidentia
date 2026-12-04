"""Analyzer unit tests that run without the forensic binaries.

Parsing/normalization logic is tested by stubbing ``BaseAnalyzer.run`` so the
tests are hermetic — no tshark/vol/tsk/yara required.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from app.core.config import settings
from analyzers.base import AnalyzerError, BaseAnalyzer, ToolResult
from analyzers.tshark_analyzer import TSharkAnalyzer, _is_public_ip


def test_is_public_ip() -> None:
    assert _is_public_ip("8.8.8.8") is True
    assert _is_public_ip("10.0.0.1") is False
    assert _is_public_ip("127.0.0.1") is False
    assert _is_public_ip("not-an-ip") is False


def test_base_analyzer_rejects_path_escape(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "EVIDENCE_DIR", str(tmp_path / "evidence"))
    monkeypatch.setattr(settings, "ARTIFACTS_DIR", str(tmp_path / "artifacts"))

    class _Dummy(BaseAnalyzer):
        def analyze(self) -> list[dict]:
            return []

    outside = tmp_path / "etc" / "passwd"
    with pytest.raises(AnalyzerError, match="escapes evidence root"):
        _Dummy(job_id=uuid.uuid4(), evidence_path=outside)


def test_tshark_dns_flags_suspicious(tmp_path, monkeypatch) -> None:
    ev_dir = tmp_path / "evidence"
    ev_dir.mkdir()
    pcap = ev_dir / "c.pcapng"
    pcap.write_bytes(b"\x00")
    monkeypatch.setattr(settings, "EVIDENCE_DIR", str(ev_dir))
    monkeypatch.setattr(settings, "ARTIFACTS_DIR", str(tmp_path / "artifacts"))

    analyzer = TSharkAnalyzer(job_id=uuid.uuid4(), evidence_path=pcap, params={"extract": ["dns"]})

    # Stub the subprocess layer: two DNS queries, one with a suspicious TLD.
    def fake_run(argv, *, timeout=None):  # noqa: ANN001, ANN202
        return ToolResult(0, "good.example.com\nmalicious-domain.top\n", "", argv)

    monkeypatch.setattr(analyzer, "run", fake_run)
    findings = analyzer.analyze()
    severities = {f["data"]["query"]: f["severity"] for f in findings}
    assert severities["good.example.com"] == "info"
    assert severities["malicious-domain.top"] == "medium"
