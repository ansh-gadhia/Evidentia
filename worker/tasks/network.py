"""Network forensics tasks (TShark): the offline sweep plus on-demand,
Wireshark-style operations (filtered packet list, per-packet dissection, Follow
Stream, object export) that run tshark live against the stored pcap."""

from __future__ import annotations

import uuid
from pathlib import Path

import pcap_tools
from analyzers.tshark_analyzer import TSharkAnalyzer
from app.core.database import SessionLocal
from app.models.evidence import Evidence
from celery_app import celery
from tasks._runner import run_analysis


@celery.task(name="tasks.network.run", bind=False)
def run(job_id: str) -> dict:
    return run_analysis(job_id, TSharkAnalyzer)


def _pcap_path(evidence_id: str) -> str | None:
    db = SessionLocal()
    try:
        ev = db.get(Evidence, uuid.UUID(evidence_id))
        if ev is None or not ev.storage_uri:
            return None
        return str(Path(ev.storage_uri))
    finally:
        db.close()


@celery.task(name="tasks.network.packets", bind=False)
def packets(evidence_id: str, display_filter: str = "", columns: list[str] | None = None,
            limit: int = 5000) -> dict:
    p = _pcap_path(evidence_id)
    if not p:
        return {"error": "evidence not found"}
    return pcap_tools.list_packets(p, display_filter, columns, limit)


@celery.task(name="tasks.network.packet_detail", bind=False)
def packet_detail(evidence_id: str, number: int) -> dict:
    p = _pcap_path(evidence_id)
    if not p:
        return {"error": "evidence not found"}
    return pcap_tools.packet_detail(p, number)


@celery.task(name="tasks.network.follow", bind=False)
def follow(evidence_id: str, proto: str, stream: int) -> dict:
    p = _pcap_path(evidence_id)
    if not p:
        return {"error": "evidence not found"}
    return pcap_tools.follow_stream(p, proto, stream)


@celery.task(name="tasks.network.export", bind=False)
def export(evidence_id: str, proto: str) -> dict:
    p = _pcap_path(evidence_id)
    if not p:
        return {"error": "evidence not found"}
    return pcap_tools.export_objects(p, proto)
