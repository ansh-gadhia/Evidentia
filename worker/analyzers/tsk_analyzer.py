"""Disk forensics adapter (The Sleuth Kit) — Autopsy-style.

Produces a structured **file tree** (not a flat dump) that the UI renders as a
navigable browser, plus partition/filesystem metadata, deleted files, and a
timeline of real (non-system) files.

Implementation notes:
  * The file listing is parsed from ``fls -m`` (the mactime *body* format), which
    is stable and pipe-delimited:
        0|/path|inode|mode|uid|gid|size|atime|mtime|ctime|crtime
    This is far more robust than scraping the human ``fls -p`` output. If the body
    format yields nothing we fall back to parsing ``fls -rp`` directly so a quirky
    image still lists files.
  * Deleted entries are identified with ``fls -rd`` (deleted-only) and matched
    back to the listing by inode.
  * NTFS/system metadata files (``$MFT``, ``$Boot`` …) are flagged ``system`` so
    the UI can hide them by default (like Autopsy).
  * If The Sleuth Kit cannot read the image at all (e.g. a VMDK/VHD that needs
    libvmdk/libvhdi, an encrypted volume, or a corrupt header), the **actual tool
    stderr is surfaced into the finding** so the UI explains *why* — instead of
    silently showing an empty table.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path

from app.core.config import settings
from analyzers.base import BaseAnalyzer
import imaging
import sensitive

# Cap the file list embedded in a single finding (huge disks paginate later).
_FILE_CAP = 20000
_TIMELINE_CAP = 2000

# Content-scan budgets (overridable via job params).
_SCAN_MAX_FILES = 4000
_SCAN_MAX_BYTES_PER_FILE = 4 * 1024 * 1024
_SCAN_TOTAL_BUDGET = 1024 * 1024 * 1024
_SCAN_SMALL_UNKNOWN = 256 * 1024  # scan extension-less files up to this size too

# Text/document/config extensions worth scanning for sensitive content.
_TEXT_EXTS = {
    ".txt", ".log", ".csv", ".tsv", ".json", ".xml", ".html", ".htm", ".md",
    ".ini", ".cfg", ".conf", ".config", ".yml", ".yaml", ".eml", ".msg", ".mbox",
    ".vcf", ".sql", ".env", ".bak", ".rtf", ".tex", ".srt", ".sh", ".bat", ".ps1",
    ".py", ".js", ".ts", ".php", ".java", ".rb", ".pl", ".properties", ".toml",
    ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".pdf", ".odt", ".ods",
}
# Filename hints for files that commonly hold secrets/keys.
_SECRET_EXTS = {".pem", ".key", ".pfx", ".p12", ".keystore", ".jks", ".ppk", ".asc"}
_SECRET_NAMES = ("id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "password", "passwd",
                 "secret", "credential", "wallet", "config", "shadow", "htpasswd")

# fls deleted-listing line: "r/r * 64-128-2:\tname"  (the inode is what we key on)
_DELETED_LINE = re.compile(r"^[\w./-]+/[\w./-]+\s+\*?\s*(?P<inode>[\d-]+):")
# fls -rp human line: "r/r 16-128-1:\tDocuments/file.txt"  or  "r/r * 20-128-1:\tdeleted.txt"
_FLS_LINE = re.compile(
    r"^(?P<type>[\w-]+/[\w-]+)\s+(?P<star>\*\s+)?(?P<inode>[\d-]+):\s*(?P<path>.+)$"
)


def _iso(epoch: str) -> str | None:
    """Convert an fls body epoch field to ISO-8601 UTC, or None for 0/empty."""
    try:
        e = int(epoch)
    except (TypeError, ValueError):
        return None
    if e <= 0:
        return None
    try:
        return datetime.fromtimestamp(e, tz=UTC).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _filetime_iso(ft: int) -> str | None:
    """Windows FILETIME (100ns since 1601) → ISO-8601 UTC."""
    if ft <= 0:
        return None
    try:
        return datetime.fromtimestamp(ft / 10_000_000 - 11_644_473_600, tz=UTC).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _parse_recycle_i(data: bytes) -> dict | None:
    """Parse a Windows ``$I`` Recycle Bin metadata file.

    Layout: int64 version, int64 original-size, int64 FILETIME delete-time, then the
    original path as UTF-16LE (v1: fixed 520 bytes; v2: int32 char-count + string).
    """
    if len(data) < 24:
        return None
    version = int.from_bytes(data[0:8], "little")
    size = int.from_bytes(data[8:16], "little")
    deleted_at = _filetime_iso(int.from_bytes(data[16:24], "little"))
    if version >= 2 and len(data) >= 28:
        nchars = int.from_bytes(data[24:28], "little")
        raw = data[28:28 + nchars * 2]
    else:
        raw = data[24:24 + 520]
    path = raw.decode("utf-16-le", "replace").split("\x00", 1)[0].strip()
    if not path:
        return None
    return {"path": path, "size": size, "deleted_at": deleted_at}


# True filesystem metadata. Deliberately EXCLUDES $OrphanFiles (recovered deleted
# files) and $Recycle.Bin (user-deleted files) — those are exactly what an analyst
# wants to see, not noise to hide.
_NTFS_META = {
    "$MFT", "$MFTMirr", "$LogFile", "$Volume", "$AttrDef", "$Bitmap", "$Boot",
    "$BadClus", "$Secure", "$UpCase", "$Extend",
}
_FAT_META = {"$MBR", "$FAT1", "$FAT2"}


def _is_system(name: str, path: str) -> bool:
    if name in _NTFS_META or name in _FAT_META:
        return True
    # $Extend children ($UsnJrnl, $Quota, $ObjId, $Reparse, …) are metadata too.
    return path == "/$Extend" or path.startswith("/$Extend/")


class TSKAnalyzer(BaseAnalyzer):
    tool = "tsk"

    def __post_init__(self) -> None:
        super().__post_init__()
        # The image path TSK actually reads — may be a raw export of an EWF file.
        self._img: str = str(self.evidence_path)
        self._convert_diag: dict = {}

    def _tool(self, name: str) -> str:
        return str(Path(settings.TSK_BIN_DIR) / name)

    def _prepare_image(self) -> None:
        """If the evidence is an EWF/AFF container, export it to a (cached) raw
        image that TSK can read without tripping libewf's segfault on modern E01s.

        Sets ``self._img`` to the raw path (or leaves it as the original file). The
        cached raw is reused by the content extractor, so we do NOT delete it.
        """
        cache_dir = Path(settings.ARTIFACTS_DIR) / "_raw"
        self._img, self._convert_diag = imaging.prepare_raw_image(self.evidence_path, cache_dir)

    # ── Partitions / filesystem metadata ─────────────────────────────────--
    def _partitions(self) -> tuple[list[dict], str]:
        """Return (partitions, mmls_stderr).  Empty list ⇒ no partition table."""
        result = self.run([self._tool("mmls"), self._img])
        parts = []
        for line in result.stdout.splitlines():
            cols = line.split()
            if len(cols) < 6:
                continue
            if not (cols[0].endswith(":") and cols[0][:-1].isdigit()):
                continue
            if not (cols[2].isdigit() and cols[4].isdigit()):
                continue
            parts.append(
                {
                    "start": int(cols[2]),
                    "length": int(cols[4]),
                    "desc": " ".join(cols[5:]),
                }
            )
        return parts, (result.stderr or "").strip()

    def _filesystem_targets(self, parts: list[dict]) -> list[tuple[int | None, str]]:
        """The (offset, label) of every filesystem to analyze.

        - explicit ``partition_offset`` param  → just that one
        - partition table present              → every real filesystem partition
        - no partition table (bare image)      → the whole image
        """
        explicit = self.params.get("partition_offset")
        if explicit is not None:
            return [(int(explicit), f"sector {explicit}")]
        skip = (
            "unallocated", "primary table", "safety", "disk slack",
            "meta", "extended", "gpt header", "gpt safety",
        )
        fs_parts = [p for p in parts if not any(s in p["desc"].lower() for s in skip)]
        if fs_parts:
            return [(p["start"], f"sector {p['start']} · {p['desc']}") for p in fs_parts]
        return [(None, "whole image")]

    def _fsstat(self, offset: int | None) -> dict:
        argv = [self._tool("fsstat")]
        if offset is not None:
            argv += ["-o", str(offset)]
        argv += [self._img]
        result = self.run(argv)
        meta: dict[str, str] = {}
        for line in result.stdout.splitlines():
            if not line or line[0].isspace() or ":" not in line:
                continue
            if "INFORMATION" in line or "---" in line:
                continue
            key, _, val = line.partition(":")
            if val.strip():
                meta[key.strip()] = val.strip()
        return meta

    def _deleted_inodes(self, offset: int | None) -> set[str]:
        argv = [self._tool("fls"), "-rdp"]
        if offset is not None:
            argv += ["-o", str(offset)]
        argv += [self._img]
        result = self.run(argv)
        inodes: set[str] = set()
        for line in result.stdout.splitlines():
            m = _DELETED_LINE.match(line.strip())
            if m:
                inodes.add(m.group("inode"))
        return inodes

    def _parse_body(self, stdout: str, deleted: set[str]) -> list[dict]:
        files: list[dict] = []
        seen: set[str] = set()
        for line in stdout.splitlines():
            cols = line.split("|")
            if len(cols) < 11:
                continue
            path = cols[1]
            if "($FILE_NAME)" in path:  # NTFS duplicate timestamp row
                continue
            if path in seen:
                continue
            seen.add(path)
            inode = cols[2]
            mode = cols[3]
            ftype = "dir" if mode[:1] == "d" else "file"
            size = int(cols[6]) if cols[6].lstrip("-").isdigit() else 0
            name = path.rstrip("/").rsplit("/", 1)[-1] or "/"
            files.append(
                {
                    "path": path,
                    "name": name,
                    "type": ftype,
                    "size": size,
                    "inode": inode,
                    "mode": mode,            # e.g. "r/rrwxrwxrwx"
                    "uid": cols[4],
                    "gid": cols[5],
                    "deleted": inode in deleted,
                    "system": _is_system(name, path),
                    "atime": _iso(cols[7]),
                    "mtime": _iso(cols[8]),
                    "ctime": _iso(cols[9]),
                    "crtime": _iso(cols[10]),
                }
            )
        return files

    def _parse_human(self, stdout: str) -> list[dict]:
        """Fallback: parse ``fls -rp`` when the body format yields nothing."""
        files: list[dict] = []
        seen: set[str] = set()
        for raw in stdout.splitlines():
            m = _FLS_LINE.match(raw.strip())
            if not m:
                continue
            ftype = "dir" if m.group("type").startswith("d") else "file"
            path = "/" + m.group("path").strip().lstrip("/")
            if "($FILE_NAME)" in path or path in seen:
                continue
            seen.add(path)
            name = path.rstrip("/").rsplit("/", 1)[-1] or "/"
            files.append(
                {
                    "path": path,
                    "name": name,
                    "type": ftype,
                    "size": 0,
                    "inode": m.group("inode"),
                    "mode": None, "uid": None, "gid": None,
                    "deleted": bool(m.group("star")),
                    "system": _is_system(name, path),
                    "atime": None, "mtime": None, "ctime": None, "crtime": None,
                }
            )
        return files

    def _files(self, offset: int | None) -> tuple[list[dict], dict]:
        """Return (files, diagnostics). diagnostics explains an empty listing."""
        body_argv = [self._tool("fls"), "-m", "/", "-r"]
        if offset is not None:
            body_argv += ["-o", str(offset)]
        body_argv += [self._img]
        body = self.run(body_argv)
        deleted = self._deleted_inodes(offset)

        files = self._parse_body(body.stdout, deleted)
        used = "fls -m (body)"
        if not files:
            # Fallback to the human listing — covers images the body format chokes on.
            human_argv = [self._tool("fls"), "-rp"]
            if offset is not None:
                human_argv += ["-o", str(offset)]
            human_argv += [self._img]
            human = self.run(human_argv)
            files = self._parse_human(human.stdout)
            used = "fls -rp (fallback)"
            diag_stderr = (body.stderr or human.stderr or "").strip()
            rc = body.returncode if body.returncode else human.returncode
        else:
            diag_stderr = (body.stderr or "").strip()
            rc = body.returncode

        # Directories first, then by path — nice default tree ordering.
        files.sort(key=lambda f: (f["type"] != "dir", f["path"].lower()))
        diag = {
            "parser": used,
            "fls_returncode": rc,
            "fls_stderr": diag_stderr[:2000],
        }
        return files, diag

    def _recycle_bin(self, files: list[dict], offset: int | None) -> list[dict]:
        """Recover Windows Recycle Bin deletions by parsing ``$I`` metadata files
        and pairing them with their ``$R`` content file (Autopsy-style).

        Pairing keys on the random id between ``$I``/``$R`` and the extension
        (``$IG98B7L.txt`` ↔ ``$RG98B7L.txt`` → ``G98B7L``), which is robust even if
        the two ever differ in case/extension.
        """
        def _rid(name: str) -> str:
            return name[2:].rsplit(".", 1)[0].upper()

        # Index $R content files by (parent dir, id) for pairing.
        r_index: dict[tuple[str, str], dict] = {}
        for f in files:
            if f["name"].startswith("$R") and "RECYCLE" in f["path"].upper():
                parent = f["path"].rsplit("/", 1)[0]
                r_index[(parent, _rid(f["name"]))] = f

        out: list[dict] = []
        for f in files:
            if not (f["name"].startswith("$I") and "RECYCLE" in f["path"].upper()):
                continue
            try:
                raw, _ = imaging.extract_file_bytes(self._img, f["inode"], offset, 4096)
            except Exception:  # noqa: BLE001 - a bad $I shouldn't fail the whole job
                continue
            meta = _parse_recycle_i(raw)
            if not meta:
                continue
            parent = f["path"].rsplit("/", 1)[0]
            content = r_index.get((parent, _rid(f["name"])))
            orig = meta["path"].replace("\\", "/")
            out.append(
                {
                    "original_path": meta["path"],
                    "original_name": orig.rstrip("/").rsplit("/", 1)[-1] or meta["path"],
                    "size": meta["size"],
                    "deleted_at": meta["deleted_at"],
                    "meta_path": f["path"],
                    "content_path": content["path"] if content else None,
                    "content_inode": content["inode"] if content else None,
                }
            )
        return out

    # ── Content scanning (PII / secrets / IOCs) ────────────────────────────--
    def _scan_candidates(self, files: list[dict]) -> list[dict]:
        """Pick which files to read & scan, prioritising the high-value ones."""
        cands: list[tuple[tuple, dict]] = []
        for f in files:
            if f["type"] != "file" or f["system"]:
                continue
            name = f["name"].lower()
            ext = name[name.rfind("."):] if "." in name else ""
            size = f["size"] or 0
            is_text = ext in _TEXT_EXTS
            is_secret = ext in _SECRET_EXTS or any(s in name for s in _SECRET_NAMES)
            small_unknown = 0 < size <= _SCAN_SMALL_UNKNOWN
            if not (f["deleted"] or is_text or is_secret or small_unknown):
                continue
            # Skip clearly-too-big files unless they're flagged interesting.
            if size > _SCAN_MAX_BYTES_PER_FILE and not (is_secret or f["deleted"]):
                continue
            # Sort key: deleted first, then secret/text, then by size (small first).
            prio = (0 if f["deleted"] else 1, 0 if (is_text or is_secret) else 1, size)
            cands.append((prio, f))
        cands.sort(key=lambda c: c[0])
        return [f for _p, f in cands]

    def _scan_content(
        self, files: list[dict], offset: int | None, prefix: str, label: str
    ) -> tuple[list[dict], dict, dict]:
        """icat-read candidate files and scan their bytes for sensitive data.

        Returns (findings, sensitive_index, sensitive_counts) where
        ``sensitive_index`` maps inode → {kind: count} (used by the UI to badge
        rows) and ``sensitive_counts`` aggregates kind → total for the filesystem.
        """
        if not self.params.get("scan_content", True):
            return [], {}, {}
        max_files = int(self.params.get("scan_max_files", _SCAN_MAX_FILES))
        per_file_cap = min(
            int(self.params.get("scan_max_bytes", _SCAN_MAX_BYTES_PER_FILE)),
            _SCAN_MAX_BYTES_PER_FILE,
        )
        evidence_id = self.evidence_path.parent.name
        evidence_name = self.evidence_path.name

        findings: list[dict] = []
        index: dict[str, dict[str, int]] = {}
        counts: dict[str, int] = {}
        scanned = 0
        spent = 0
        for f in self._scan_candidates(files):
            if scanned >= max_files or spent >= _SCAN_TOTAL_BUDGET:
                break
            try:
                data, _trunc = imaging.extract_file_bytes(
                    self._img, f["inode"], offset, per_file_cap
                )
            except Exception:  # noqa: BLE001 - one unreadable file shouldn't fail the job
                continue
            if not data:
                continue
            scanned += 1
            spent += len(data)
            matches = sensitive.scan_bytes(data)
            if not matches:
                continue

            per_kind: dict[str, int] = {}
            indicators: list[dict] = []
            ioc_seen: set[tuple[str, str]] = set()
            for m in matches:
                per_kind[m["kind"]] = per_kind.get(m["kind"], 0) + 1
                counts[m["kind"]] = counts.get(m["kind"], 0) + 1
                if m.get("ioc_type") and m.get("value"):
                    key = (m["ioc_type"], m["value"])
                    if key not in ioc_seen:
                        ioc_seen.add(key)
                        indicators.append(
                            {"ioc_type": m["ioc_type"], "value": m["value"], "confidence": 0.6}
                        )
            index[f["inode"]] = per_kind
            findings.append(
                {
                    "category": "disk.sensitive",
                    "title": (
                        f"{prefix}Sensitive data — {f['path']}"
                        f"{' (deleted)' if f['deleted'] else ''}: {sensitive.summarize(matches)}"
                    ),
                    "severity": sensitive.top_severity(matches),
                    "data": {
                        "path": f["path"],
                        "name": f["name"],
                        "inode": f["inode"],
                        "offset": offset,
                        "deleted": f["deleted"],
                        "size": f["size"],
                        "partition": label,
                        "evidence_id": evidence_id,
                        "evidence_name": evidence_name,
                        "categories": per_kind,
                        "match_count": len(matches),
                        "matches": matches[:120],
                        "truncated": len(matches) > 120,
                    },
                    "indicators": indicators,
                }
            )
        return findings, index, counts

    # ── Per-filesystem analysis ─────────────────────────────────────────────
    def _analyze_fs(
        self, offset: int | None, label: str, list_deleted: bool, build_timeline: bool
    ) -> tuple[list[dict], dict]:
        """Analyze one filesystem. Returns (findings, diagnostics)."""
        files, diag = self._files(offset)
        if not files and offset is not None:
            return [], diag  # empty partition — caller decides whether to surface
        fs_meta = self._fsstat(offset)
        deleted_files = [f for f in files if f["deleted"]]
        user_files = [f for f in files if not f["system"]]
        recycle_bin = self._recycle_bin(files, offset)
        prefix = f"[{label}] " if offset is not None else ""

        # Scan file contents for PII / secrets / IOCs before assembling findings,
        # so the filesystem summary can carry the per-inode index & totals.
        sensitive_findings, sensitive_index, sensitive_counts = self._scan_content(
            files, offset, prefix, label
        )

        out: list[dict] = [
            {
                "category": "disk.filesystem",
                "title": (
                    f"{prefix}{fs_meta.get('File System Type', '?')}: "
                    f"{len(files)} entries · {len(user_files)} user · "
                    f"{len(deleted_files)} unallocated · {len(recycle_bin)} recycle-bin"
                    + (f" · {sum(sensitive_counts.values())} sensitive hits" if sensitive_counts else "")
                ),
                "severity": "info",
                "data": {
                    "filesystem": fs_meta,
                    "offset": offset,
                    "partition": label,
                    "evidence_id": self.evidence_path.parent.name,
                    "evidence_name": self.evidence_path.name,
                    "counts": {
                        "total": len(files),
                        "user": len(user_files),
                        "deleted": len(deleted_files),
                        "system": len(files) - len(user_files),
                        "recycle_bin": len(recycle_bin),
                        "sensitive": sum(sensitive_counts.values()),
                    },
                    "recycle_bin": recycle_bin,
                    "sensitive_index": sensitive_index,
                    "sensitive_counts": sensitive_counts,
                    "diagnostics": {**self._convert_diag, **diag},
                    "truncated": len(files) > _FILE_CAP,
                    "files": files[:_FILE_CAP],
                },
            }
        ]
        out.extend(sensitive_findings)
        if list_deleted:
            for f in deleted_files[:500]:
                out.append(
                    {
                        "category": "disk.deleted_file",
                        "title": f"{prefix}Deleted file: {f['path']}",
                        "severity": "low" if not f["system"] else "info",
                        "data": {**f, "offset": offset},
                    }
                )
        if build_timeline:
            events = 0
            for f in user_files:
                ts = f["mtime"] or f["crtime"] or f["ctime"]
                if not ts:
                    continue
                out.append(
                    {
                        "category": "disk.timeline",
                        "title": f"{prefix}{f['path']}{' (deleted)' if f['deleted'] else ''}",
                        "severity": "low" if f["deleted"] else "info",
                        "data": {
                            "timestamp": ts,
                            "path": f["path"],
                            "size": f["size"],
                            "deleted": f["deleted"],
                            "offset": offset,
                            "mtime": f["mtime"],
                            "atime": f["atime"],
                            "ctime": f["ctime"],
                            "crtime": f["crtime"],
                        },
                    }
                )
                events += 1
                if events >= _TIMELINE_CAP:
                    break
        return out, diag

    # ── Orchestration ──────────────────────────────────────────────────────
    def analyze(self) -> list[dict]:
        list_deleted = self.params.get("list_deleted", True)
        build_timeline = self.params.get("build_timeline", True)
        findings: list[dict] = []

        # Convert E01/EWF → raw up front so TSK never touches the container directly.
        # (This can be slow for large E01s, so flag it before and after.)
        self.progress(3)
        self._prepare_image()
        self.progress(10)

        parts, mmls_stderr = self._partitions()
        for part in parts:
            findings.append(
                {
                    "category": "disk.partition",
                    "title": f"Partition @ sector {part['start']}: {part['desc']}",
                    "severity": "info",
                    "data": part,
                }
            )

        # Analyze EVERY filesystem on the image (multi-partition support).
        targets = self._filesystem_targets(parts)
        total = len(targets) or 1
        analyzed = 0
        last_diag: dict = {}
        for i, (offset, label) in enumerate(targets):
            fs_findings, diag = self._analyze_fs(offset, label, list_deleted, build_timeline)
            last_diag = diag or last_diag
            if fs_findings:
                analyzed += 1
            findings.extend(fs_findings)
            self.progress(10 + int(80 * (i + 1) / total))  # 10 → 90 across filesystems

        if analyzed == 0:
            # Surface WHY nothing was readable — the real tool errors, not a blank UI.
            ewf_failed = self._convert_diag.get("converted_to_raw") is False
            reason = (
                self._convert_diag.get("ewfexport_stderr")
                or last_diag.get("fls_stderr")
                or mmls_stderr
                or "The Sleuth Kit could not read this image."
            )
            hint = ""
            low = (reason or "").lower()
            if ewf_failed:
                hint = (
                    " The EWF/E01 container could not be exported to raw (ewfexport failed). "
                    "This usually means a corrupt/incomplete E01 or an unsupported compression. "
                    "Re-acquire the image or export it to RAW/DD and re-upload."
                )
            elif "cannot determine" in low or "not a" in low or "magic" in low:
                hint = (
                    " The image format may be unsupported by this build "
                    "(VMDK/VHD need libvmdk/libvhdi; RAW/DD and E01 are supported). "
                    "Convert it to RAW/DD and re-upload."
                )
            findings.append(
                {
                    "category": "disk.filesystem",
                    "title": "No readable filesystem found on the image",
                    "severity": "medium",
                    "description": f"{reason}{hint}",
                    "data": {
                        "filesystem": {},
                        "offset": None,
                        "counts": {"total": 0, "user": 0, "deleted": 0, "system": 0},
                        "diagnostics": {
                            "mmls_stderr": mmls_stderr[:2000],
                            **self._convert_diag,
                            **last_diag,
                            "hint": hint.strip(),
                        },
                        "files": [],
                    },
                }
            )
        return findings
