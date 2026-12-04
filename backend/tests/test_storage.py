"""Unit tests for storage path safety (no DB required)."""

from __future__ import annotations

import uuid

import pytest

from app.services import storage


def test_evidence_path_is_confined() -> None:
    cid, eid = uuid.uuid4(), uuid.uuid4()
    path = storage.evidence_path(cid, eid, "image.E01")
    assert str(cid) in str(path)
    assert str(eid) in str(path)
    assert path.name == "image.E01"


def test_filename_directory_components_are_stripped() -> None:
    cid, eid = uuid.uuid4(), uuid.uuid4()
    # A traversal attempt in the filename collapses to just the basename.
    path = storage.evidence_path(cid, eid, "../../etc/passwd")
    assert path.name == "passwd"
    assert ".." not in str(path)


def test_safe_join_rejects_escape() -> None:
    with pytest.raises(ValueError, match="escapes storage root"):
        storage._safe_join("/data/storage/evidence", "..", "..", "etc", "shadow")
