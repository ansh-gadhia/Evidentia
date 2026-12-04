"""On-demand TShark helpers for the Wireshark-style network UI.

These run ``tshark`` live against a stored pcap to power the interactive features
the offline ``network.packets`` summary can't: real display-filter search, custom
columns, full per-packet dissection, Follow-Stream reassembly, and object/artifact
export. All invocations use an argv list with ``shell=False``; the display filter
is placed only in the ``-Y`` slot (tshark validates it), field/column names are
regex-checked, and protocol selectors come from an allow-list.
"""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess  # noqa: S404 - forensic tooling; argv lists, shell=False
import tempfile

# A valid tshark field/column name (e.g. "tcp.port", "_ws.col.Info").
_FIELD_RE = re.compile(r"^(_ws\.col\.[A-Za-z]+|[A-Za-z0-9_][A-Za-z0-9_.]*)$")

# The always-present columns behind the Wireshark-style packet list. Extra
# user-chosen columns are appended after these.
BASE_COLUMNS = [
    "frame.number", "frame.time_relative", "ip.src", "ipv6.src", "eth.src",
    "ip.dst", "ipv6.dst", "eth.dst", "_ws.col.Protocol", "frame.len",
    "_ws.col.Info", "tcp.stream", "udp.stream",
]

_FOLLOW_PROTOS = {"tcp", "udp", "http", "tls"}
_EXPORT_PROTOS = {"http", "smb", "tftp", "imf", "dicom", "ftp-data"}
_HEX_LINE = re.compile(r"^\t?[0-9a-fA-F]+$")


def _tshark() -> str:
    return shutil.which("tshark") or "tshark"


def _run(args: list[str], timeout: int) -> subprocess.CompletedProcess:
    return subprocess.run(  # noqa: S603
        [_tshark(), *args], capture_output=True, text=True, timeout=timeout, shell=False, check=False
    )


def list_packets(
    pcap: str, display_filter: str = "", columns: list[str] | None = None,
    limit: int = 5000, *, timeout: int = 300,
) -> dict:
    """Packet list with an optional real display filter + extra columns."""
    extra = [c for c in (columns or []) if c]
    for c in extra:
        if not _FIELD_RE.match(c):
            return {"error": f"invalid column: {c}"}
    cols = BASE_COLUMNS + [c for c in extra if c not in BASE_COLUMNS]

    args = ["-r", pcap, "-n"]
    if display_filter:
        args += ["-Y", display_filter]
    args += ["-T", "fields", "-E", "separator=\t", "-E", "occurrence=f"]
    for c in cols:
        args += ["-e", c]
    proc = _run(args, timeout)
    if proc.returncode != 0 and not proc.stdout:
        return {"error": (proc.stderr or "tshark error").strip()[:600]}

    lines = proc.stdout.splitlines()
    rows = []
    for line in lines[:limit]:
        parts = line.split("\t")
        rows.append({cols[i]: (parts[i] if i < len(parts) else "") for i in range(len(cols))})
    return {"columns": cols, "extra": [c for c in extra if c not in BASE_COLUMNS],
            "rows": rows, "total": len(lines), "truncated": len(lines) > limit}


def packet_detail(pcap: str, number: int, *, timeout: int = 120) -> dict:
    """Full per-packet dissection tree + raw hex (Wireshark's middle & bottom panes)."""
    n = int(number)
    proc = _run(["-r", pcap, "-n", "-Y", f"frame.number=={n}", "-T", "json"], timeout)
    if proc.returncode != 0 and not proc.stdout:
        return {"error": (proc.stderr or "tshark error").strip()[:600]}
    try:
        data = json.loads(proc.stdout or "[]")
    except json.JSONDecodeError:
        return {"error": "could not parse packet dissection"}
    if not data:
        return {"error": "packet not found"}
    # Raw bytes pane (hex + ASCII), like Wireshark's bottom pane.
    hx = _run(["-r", pcap, "-n", "-Y", f"frame.number=={n}", "-x"], timeout)
    return {
        "number": n,
        "layers": data[0].get("_source", {}).get("layers", {}),
        "hex": (hx.stdout or "")[:65536],
    }


def follow_stream(pcap: str, proto: str, stream: int, *, timeout: int = 120) -> dict:
    """Reassemble a conversation (Follow … Stream). Returns directional chunks."""
    if proto not in _FOLLOW_PROTOS:
        return {"error": f"unsupported follow protocol: {proto}"}
    proc = _run(["-r", pcap, "-n", "-q", "-z", f"follow,{proto},raw,{int(stream)}"], timeout)
    if proc.returncode != 0 and not proc.stdout:
        return {"error": (proc.stderr or "tshark error").strip()[:600]}

    node0 = node1 = ""
    chunks: list[dict] = []
    c2s = s2c = 0
    for line in proc.stdout.splitlines():
        if line.startswith("Node 0:"):
            node0 = line.split(":", 1)[1].strip()
        elif line.startswith("Node 1:"):
            node1 = line.split(":", 1)[1].strip()
        elif _HEX_LINE.match(line):
            server = line.startswith("\t")
            try:
                raw = bytes.fromhex(line.strip())
            except ValueError:
                continue
            chunks.append(
                {"dir": "s2c" if server else "c2s",
                 "text": raw.decode("latin-1", "replace"),
                 "bytes": len(raw)}
            )
            if server:
                s2c += len(raw)
            else:
                c2s += len(raw)
    return {"proto": proto, "stream": int(stream), "node0": node0, "node1": node1,
            "client_bytes": c2s, "server_bytes": s2c, "chunks": chunks}


def export_objects(pcap: str, proto: str, *, max_files: int = 300,
                   max_bytes: int = 8 * 1024 * 1024, timeout: int = 300) -> dict:
    """Extract transferred objects/artifacts (Wireshark's Export Objects)."""
    if proto not in _EXPORT_PROTOS:
        return {"error": f"unsupported export protocol: {proto}"}
    with tempfile.TemporaryDirectory(prefix="cf-export-") as d:
        _run(["-r", pcap, "-n", "--export-objects", f"{proto},{d}"], timeout)
        items: list[dict] = []
        for name in sorted(os.listdir(d))[:max_files]:
            p = os.path.join(d, name)
            if not os.path.isfile(p):
                continue
            size = os.path.getsize(p)
            with open(p, "rb") as fh:
                data = fh.read(max_bytes + 1)
            items.append(
                {"filename": name, "size": size, "truncated": len(data) > max_bytes,
                 "content_b64": base64.b64encode(data[:max_bytes]).decode("ascii")}
            )
    return {"proto": proto, "objects": items}
