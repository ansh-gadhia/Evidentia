"""Shared disk-imaging helpers (The Sleuth Kit + libewf).

Two concerns live here so both the disk *analyzer* and the on-demand *content
extractor* share one implementation:

  * ``prepare_raw_image`` — Debian's libewf (2014) segfaults when TSK reads
    modern E01/EWF images directly, so we export the container to a **raw** image
    with ``ewfexport`` and let TSK read that. The raw export is **cached per
    evidence item** (keyed by the evidence UUID, which is the parent directory of
    the stored file) so repeated views and re-runs don't re-convert.
  * ``extract_file_bytes`` — stream a single file's content out of an image by
    inode using ``icat``, capped so a huge file can't exhaust memory.

A disk image may also arrive as an **ordered fragment set** rather than one file:

  * EWF segment sets (``image.E01``, ``.E02``, …) — libewf stitches these itself
    given only the first segment, so we just point ``ewfexport`` at the ``.E01``.
  * Raw/dd split sets (``image.001``, ``.002`` … or ``image.aa``, ``.ab`` …) carry
    no container metadata, so we stream-concatenate the ordered parts into one
    cached raw image, mirroring the E01→raw cache. ``resolve_image_files`` /
    ``assemble_image`` do this resolution; everything downstream keeps seeing a
    single image path.

All tool invocations use an argv list with ``shell=False``; the inode is
validated by the caller before reaching here.
"""

from __future__ import annotations

import re
import shutil
import subprocess  # noqa: S404 - forensic tooling; argv lists, shell=False
from pathlib import Path

# Container formats routed through ewfexport → raw before TSK touches them. These
# are also the *first-segment* extensions of an EWF set — libewf globs the rest.
EWF_EXTS = {".e01", ".ex01", ".s01", ".l01", ".lx01", ".aff", ".aff4"}

# A raw/dd split-image part suffix: ".001".. (numeric) or ".aa".. (split(1) alpha).
_SPLIT_SUFFIX_RE = re.compile(r"^(?:\d{1,4}|[a-z]{2,4})$", re.IGNORECASE)

# Stream copy buffer for fragment reassembly (matches the hashing chunk size).
_CONCAT_CHUNK = 8 * 1024 * 1024

# fls deleted-listing line carries a "* <inode>:" marker for unallocated entries.
_DELETED_RE = re.compile(r"\*\s*([\d-]+):")


def _which(name: str) -> str:
    exe = shutil.which(name)
    if not exe:
        raise FileNotFoundError(f"required binary not found: {name}")
    return exe


def raw_cache_path(evidence_path: Path, cache_dir: Path) -> Path:
    """Deterministic cache location for an evidence item's raw export."""
    return cache_dir / f"{evidence_path.parent.name}.raw"


def _split_sort_key(p: Path) -> tuple[int, int, str]:
    """Order split parts correctly: numeric by value (.2 < .10 < .100), alpha
    lexically (.aa < .ab). Mixing schemes never happens within one set, but
    numerics sort before alphas just in case."""
    suffix = p.suffix.lstrip(".")
    if suffix.isdigit():
        return (0, int(suffix), "")
    return (1, 0, suffix.lower())


def resolve_image_files(evidence_dir: Path, nominal: Path) -> tuple[str, list[Path]]:
    """Resolve an evidence directory to the physical files of its logical image.

    Returns ``(mode, ordered_files)`` where mode is:

      * ``"single"``    — one container file (the common case; unchanged behavior)
      * ``"ewf"``       — an EWF segment set; ``ordered_files[0]`` is the ``.E01``
        and the rest are its siblings (libewf reads them from the first segment,
        but the full ordered list is used for hashing the whole acquisition)
      * ``"raw-split"`` — a raw/dd split set, parts in image order

    ``nominal`` is the evidence's recorded path; it is returned as the lone
    "single" file when the directory can't be read or is empty, so callers never
    get an empty list.
    """
    try:
        files = sorted(p for p in evidence_dir.iterdir() if p.is_file())
    except (OSError, ValueError):
        files = []
    if not files:
        return "single", [nominal]
    if len(files) == 1:
        return "single", files

    # EWF: a first-segment extension anchors a libewf-globbed set. Order the
    # segments lexically by extension (".E01" < ".E02" < … < ".E99" < ".EAA").
    ewf_firsts = [p for p in files if p.suffix.lower() in EWF_EXTS]
    if ewf_firsts:
        first = min(ewf_firsts, key=lambda p: p.suffix.lower())
        stem = first.name[: -len(first.suffix)]
        segs = sorted(
            (p for p in files if p.name.startswith(stem)),
            key=lambda p: p.suffix.lower(),
        )
        # Ensure the first segment leads regardless of extension casing.
        segs = [first, *(p for p in segs if p != first)]
        return "ewf", segs

    # Raw split: the largest group of ≥2 files that share a stem AND a uniform
    # part-suffix shape (same class + width — ".001/.002", ".aa/.ab"). Keying on
    # (stem, class, width) stops a stray sibling like "disk.raw" next to the
    # ".001/.002" set from being swept into the concatenation.
    groups: dict[tuple[str, str, int], list[Path]] = {}
    for p in files:
        suffix = p.suffix.lstrip(".")
        if _SPLIT_SUFFIX_RE.match(suffix):
            cls = "n" if suffix.isdigit() else "a"
            stem = p.name[: -len(p.suffix)]
            groups.setdefault((stem, cls, len(suffix)), []).append(p)
    parts = max((g for g in groups.values() if len(g) >= 2), key=len, default=[])
    if parts:
        return "raw-split", sorted(parts, key=_split_sort_key)

    return "single", [files[0]]


def assemble_image(evidence_path: Path, cache_dir: Path) -> tuple[Path, dict]:
    """Resolve a (possibly fragmented) evidence item to ONE image entry point.

    * single file  → that file
    * EWF set      → the ``.E01`` (ewfexport/libewf glob the remaining segments)
    * raw split    → a cached raw produced by concatenating the ordered parts

    Returns ``(image_path, diagnostics)``. The raw reassembly is cached per
    evidence item (same ``{uuid}.raw`` slot as the E01→raw export, which an item
    never needs simultaneously) and written atomically, so re-runs reuse it.
    """
    evidence_dir = evidence_path.parent
    mode, files = resolve_image_files(evidence_dir, evidence_path)
    if mode == "single":
        return files[0], {}

    diag: dict = {"fragment_mode": mode, "segments": len(files)}
    if mode == "ewf":
        return files[0], diag  # libewf reads .E02… from the .E01

    # raw-split: stream-concatenate the ordered parts into the cached raw.
    raw = raw_cache_path(evidence_path, cache_dir)
    if not (raw.exists() and raw.stat().st_size > 0):
        cache_dir.mkdir(parents=True, exist_ok=True)
        tmp = raw.with_name(raw.name + ".part")
        with tmp.open("wb") as out:
            for part in files:
                with part.open("rb") as fh:
                    shutil.copyfileobj(fh, out, length=_CONCAT_CHUNK)
        tmp.replace(raw)  # atomic publish — a partial concat is never seen as ready
    diag["reassembled_to_raw"] = True
    return raw, diag


def prepare_raw_image(evidence_path: Path, cache_dir: Path, *, timeout: int = 3600) -> tuple[str, dict]:
    """Return (image_path, diagnostics).

    First resolves any ordered fragment set to a single image entry point
    (``assemble_image``). For non-EWF inputs that resolved path is returned as-is;
    for EWF inputs it is exported to a cached raw file. On ewfexport failure the
    EWF path is returned with the error captured in diagnostics.
    """
    cache_dir.mkdir(parents=True, exist_ok=True)
    resolved, diag = assemble_image(evidence_path, cache_dir)
    if resolved.suffix.lower() not in EWF_EXTS:
        return str(resolved), diag

    fmt = resolved.suffix.lstrip(".").upper()
    raw = raw_cache_path(evidence_path, cache_dir)
    if raw.exists() and raw.stat().st_size > 0:
        return str(raw), {**diag, "source_format": fmt, "converted_to_raw": True, "cached": True}

    target = cache_dir / evidence_path.parent.name  # ewfexport appends ".raw"
    proc = subprocess.run(  # noqa: S603
        [_which("ewfexport"), "-u", "-q", "-f", "raw", "-S", "0", "-t", str(target),
         str(resolved)],
        capture_output=True, text=True, timeout=timeout, shell=False, check=False,
    )
    if raw.exists() and raw.stat().st_size > 0:
        return str(raw), {**diag, "source_format": fmt, "converted_to_raw": True, "ewfexport_rc": proc.returncode}
    return str(resolved), {
        **diag,
        "source_format": fmt,
        "converted_to_raw": False,
        "ewfexport_rc": proc.returncode,
        "ewfexport_stderr": (proc.stderr or "").strip()[:2000],
    }


def extract_file_bytes(
    image_path: str, inode: str, offset: int | None, max_bytes: int, *, timeout: int = 300
) -> tuple[bytes, bool]:
    """icat a single file's content out of ``image_path``.

    Reads at most ``max_bytes`` (+1 to detect truncation) then stops icat, so a
    multi-GB file never buffers fully. Returns (data, truncated).
    """
    argv = [_which("icat")]
    if offset is not None:
        argv += ["-o", str(offset)]
    argv += [image_path, str(inode)]
    proc = subprocess.Popen(  # noqa: S603
        argv, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, shell=False
    )
    try:
        assert proc.stdout is not None
        data = proc.stdout.read(max_bytes + 1)
    finally:
        if proc.stdout:
            proc.stdout.close()
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    truncated = len(data) > max_bytes
    return data[:max_bytes], truncated


def list_files(image_path: str, offset: int | None, *, timeout: int = 600) -> list[dict]:
    """Light file listing for on-demand search (path, name, inode, type, size, deleted).

    Parses ``fls -m`` (body format) plus ``fls -rdp`` for the deleted set. This is a
    deliberately minimal lister — the full, fallback-aware listing lives in the disk
    analyzer; search just needs inodes + paths to icat and match against.
    """
    fls = _which("fls")
    oargs = (["-o", str(offset)] if offset is not None else [])

    deleted: set[str] = set()
    drun = subprocess.run(  # noqa: S603
        [fls, "-rdp", *oargs, image_path],
        capture_output=True, text=True, timeout=timeout, shell=False, check=False,
    )
    for line in drun.stdout.splitlines():
        m = _DELETED_RE.search(line)
        if m:
            deleted.add(m.group(1))

    body = subprocess.run(  # noqa: S603
        [fls, "-m", "/", "-r", *oargs, image_path],
        capture_output=True, text=True, timeout=timeout, shell=False, check=False,
    )
    files: list[dict] = []
    seen: set[str] = set()
    for line in body.stdout.splitlines():
        cols = line.split("|")
        if len(cols) < 11:
            continue
        path = cols[1]
        if "($FILE_NAME)" in path or path in seen:
            continue
        seen.add(path)
        mode = cols[3]
        size = int(cols[6]) if cols[6].lstrip("-").isdigit() else 0
        files.append(
            {
                "path": path,
                "name": path.rstrip("/").rsplit("/", 1)[-1] or "/",
                "inode": cols[2],
                "type": "dir" if mode[:1] == "d" else "file",
                "size": size,
                "deleted": cols[2] in deleted,
            }
        )
    return files


def istat_metadata(image_path: str, inode: str, offset: int | None, *, timeout: int = 120) -> str:
    """Full TSK file metadata for one inode (attributes, runs, all MAC times)."""
    argv = [_which("istat")]
    if offset is not None:
        argv += ["-o", str(offset)]
    argv += [image_path, str(inode)]
    proc = subprocess.run(  # noqa: S603
        argv, capture_output=True, text=True, timeout=timeout, shell=False, check=False
    )
    if proc.returncode != 0 and not proc.stdout:
        return (proc.stderr or "istat returned no metadata").strip()
    return proc.stdout
