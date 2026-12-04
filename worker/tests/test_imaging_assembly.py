"""Ordered-fragment resolution & reassembly (split/segmented disk images).

The part-ordering is the failure-prone bit: a wrong order silently corrupts the
logical image and TSK reports garbage rather than an error. These tests pin the
ordering and the single/ewf/raw-split classification.
"""

from __future__ import annotations

from pathlib import Path

import imaging


def _touch(p: Path, data: bytes = b"") -> Path:
    p.write_bytes(data)
    return p


def test_single_file_is_unchanged(tmp_path: Path) -> None:
    img = _touch(tmp_path / "disk.raw", b"abc")
    mode, files = imaging.resolve_image_files(tmp_path, img)
    assert mode == "single"
    assert files == [img]


def test_empty_dir_falls_back_to_nominal(tmp_path: Path) -> None:
    nominal = tmp_path / "disk.raw"  # never written
    mode, files = imaging.resolve_image_files(tmp_path, nominal)
    assert mode == "single"
    assert files == [nominal]


def test_ewf_segment_set_anchors_on_e01(tmp_path: Path) -> None:
    # Deliberately create out of order to prove ordering, not directory order.
    for ext in ("E03", "E01", "E02"):
        _touch(tmp_path / f"disk.{ext}")
    mode, files = imaging.resolve_image_files(tmp_path, tmp_path / "disk.e01")
    assert mode == "ewf"
    assert [f.name for f in files] == ["disk.E01", "disk.E02", "disk.E03"]


def test_raw_split_numeric_orders_by_value(tmp_path: Path) -> None:
    # .2 before .10 before .100 — lexical order would get this wrong.
    for suffix in ("010", "002", "100", "001"):
        _touch(tmp_path / f"disk.{suffix}")
    mode, files = imaging.resolve_image_files(tmp_path, tmp_path / "disk.raw")
    assert mode == "raw-split"
    assert [f.name for f in files] == ["disk.001", "disk.002", "disk.010", "disk.100"]


def test_raw_split_alpha_orders_lexically(tmp_path: Path) -> None:
    for suffix in ("ab", "aa", "ba", "az"):
        _touch(tmp_path / f"disk.{suffix}")
    mode, files = imaging.resolve_image_files(tmp_path, tmp_path / "disk.dd")
    assert mode == "raw-split"
    assert [f.name for f in files] == ["disk.aa", "disk.ab", "disk.az", "disk.ba"]


def test_stray_sibling_not_swept_into_split_set(tmp_path: Path) -> None:
    # A lone "disk.raw" next to a .001/.002 set must not join the concatenation.
    _touch(tmp_path / "disk.001", b"A")
    _touch(tmp_path / "disk.002", b"B")
    _touch(tmp_path / "disk.raw", b"ZZZZ")
    mode, files = imaging.resolve_image_files(tmp_path, tmp_path / "disk.raw")
    assert mode == "raw-split"
    assert [f.name for f in files] == ["disk.001", "disk.002"]


def test_assemble_reassembles_split_in_order(tmp_path: Path) -> None:
    evidence_dir = tmp_path / "evid-uuid"
    evidence_dir.mkdir()
    _touch(evidence_dir / "disk.001", b"hello ")
    _touch(evidence_dir / "disk.002", b"world")
    cache_dir = tmp_path / "_raw"

    image, diag = imaging.assemble_image(evidence_dir / "disk.raw", cache_dir)
    assert image.read_bytes() == b"hello world"
    assert diag["fragment_mode"] == "raw-split"
    assert diag["segments"] == 2
    assert diag["reassembled_to_raw"] is True
    # Cache slot is keyed by the evidence directory name (the UUID).
    assert image == cache_dir / "evid-uuid.raw"


def test_assemble_split_is_cached(tmp_path: Path) -> None:
    evidence_dir = tmp_path / "evid-uuid"
    evidence_dir.mkdir()
    _touch(evidence_dir / "disk.001", b"one")
    _touch(evidence_dir / "disk.002", b"two")
    cache_dir = tmp_path / "_raw"

    image1, _ = imaging.assemble_image(evidence_dir / "disk.raw", cache_dir)
    mtime1 = image1.stat().st_mtime_ns
    # Mutate a part; a cached result must NOT be rebuilt from it.
    (evidence_dir / "disk.001").write_bytes(b"XXX")
    image2, _ = imaging.assemble_image(evidence_dir / "disk.raw", cache_dir)
    assert image2 == image1
    assert image2.stat().st_mtime_ns == mtime1
    assert image2.read_bytes() == b"onetwo"


def test_assemble_single_file_passthrough(tmp_path: Path) -> None:
    evidence_dir = tmp_path / "evid-uuid"
    evidence_dir.mkdir()
    img = _touch(evidence_dir / "disk.raw", b"data")
    image, diag = imaging.assemble_image(img, tmp_path / "_raw")
    assert image == img
    assert diag == {}


def test_assemble_ewf_returns_first_segment(tmp_path: Path) -> None:
    evidence_dir = tmp_path / "evid-uuid"
    evidence_dir.mkdir()
    for ext in ("E02", "E01"):
        _touch(evidence_dir / f"disk.{ext}")
    image, diag = imaging.assemble_image(evidence_dir / "disk.e01", tmp_path / "_raw")
    assert image.name == "disk.E01"  # libewf globs .E02… from here
    assert diag["fragment_mode"] == "ewf"
    assert diag["segments"] == 2


def test_prepare_raw_image_returns_reassembled_split(tmp_path: Path) -> None:
    evidence_dir = tmp_path / "evid-uuid"
    evidence_dir.mkdir()
    _touch(evidence_dir / "img.001", b"aaa")
    _touch(evidence_dir / "img.002", b"bbb")
    path, diag = imaging.prepare_raw_image(evidence_dir / "img.raw", tmp_path / "_raw")
    assert Path(path).read_bytes() == b"aaabbb"
    assert diag["fragment_mode"] == "raw-split"
