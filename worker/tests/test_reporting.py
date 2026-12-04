"""Report renderer tests (HTML/JSON only — no native PDF deps required)."""

from __future__ import annotations

import json

from reporting import render_html, render_json

SAMPLE_CONTEXT = {
    "report": {
        "id": "r1",
        "title": "Incident 42 — Final Report",
        "format": "html",
        "generated_at": "2026-06-04 12:00:00 UTC",
        "generated_by": "analyst@evidentia.local",
        "sections": ["executive_summary", "evidence", "timeline", "findings", "indicators", "appendices"],
    },
    "case": {
        "number": "CASE-2026-0001",
        "title": "Suspected intrusion",
        "description": "Lateral movement detected.",
        "classification": "Confidential",
        "status": "active",
        "owner": "lead@evidentia.local",
        "created_at": "2026-06-01T09:00:00Z",
    },
    "evidence": [
        {"label": "disk1", "type": "disk_image", "format": "e01", "size_bytes": 1024,
         "md5": "a", "sha1": "b", "sha256": "c", "status": "ready", "custody_intact": True,
         "acquired_at": "2026-06-01T10:00:00Z"},
    ],
    "findings": [
        {"id": "f1", "category": "yara.match", "title": "Mimikatz", "description": "creds",
         "severity": "critical", "reviewed": False, "data": {}},
    ],
    "severity_counts": {"critical": 1},
    "indicators": [{"type": "ip", "value": "8.8.8.8", "confidence": 0.6}],
    "timeline": [{"timestamp": "2026-06-01T10:05:00Z", "source": "disk.timeline",
                  "title": "evil.exe created", "severity": "high"}],
    "stats": {"evidence_count": 1, "finding_count": 1, "indicator_count": 1},
}


def test_render_html_includes_branding_and_data() -> None:
    html = render_html(SAMPLE_CONTEXT)
    assert "Evidentia" in html
    assert "Virtual Galaxy" in html
    assert "CASE-2026-0001" in html
    assert "Mimikatz" in html
    assert "8.8.8.8" in html


def test_render_json_roundtrips() -> None:
    data = json.loads(render_json(SAMPLE_CONTEXT))
    assert data["case"]["number"] == "CASE-2026-0001"
    assert data["stats"]["finding_count"] == 1
