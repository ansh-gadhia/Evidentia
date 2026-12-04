"""Network forensics adapter (TShark).

Capabilities: conversations, DNS extraction, HTTP extraction, TLS metadata,
suspicious indicators, IOC extraction. Each capability runs TShark with a focused
display filter and ``-T fields`` so output is line-oriented and easy to normalize.
"""

from __future__ import annotations

import base64
import binascii
import ipaddress
import re

from app.core.config import settings
from analyzers.base import BaseAnalyzer

# Heuristics for "suspicious" indicators — extended in Phase 2.
_SUSPICIOUS_TLD = re.compile(r"\.(top|xyz|ru|su|cc|tk|gq|ml)$", re.IGNORECASE)
_LONG_LABEL = re.compile(r"[a-z0-9]{25,}", re.IGNORECASE)  # DGA-ish long random labels


def _b64(s: str) -> str:
    try:
        return base64.b64decode(s + "===", validate=False).decode("utf-8", "replace")
    except (binascii.Error, ValueError):
        return ""


def _short(text: str, n: int = 180) -> str:
    """Keep finding titles readable — long URLs/query strings live in ``data``."""
    return text if len(text) <= n else text[: n - 1] + "…"


def _is_public_ip(value: str) -> bool:
    try:
        ip = ipaddress.ip_address(value)
        return not (ip.is_private or ip.is_loopback or ip.is_multicast or ip.is_unspecified)
    except ValueError:
        return False


class TSharkAnalyzer(BaseAnalyzer):
    tool = "tshark"

    def _fields(self, display_filter: str, *fields: str) -> list[list[str]]:
        argv = [settings.TSHARK_BIN, "-r", str(self.evidence_path), "-n"]
        if self.params.get("bpf_filter"):
            argv += ["-f", self.params["bpf_filter"]]
        if display_filter:
            argv += ["-Y", display_filter]
        argv += ["-T", "fields", "-E", "separator=\t"]
        for f in fields:
            argv += ["-e", f]
        result = self.run(argv)
        rows = []
        for line in result.stdout.splitlines():
            if line.strip():
                rows.append(line.split("\t"))
        return rows

    # ── Capabilities ────────────────────────────────────────────────────────
    def _conversations(self) -> list[dict]:
        rows = self._fields("ip", "ip.src", "ip.dst", "frame.len")
        pairs: dict[tuple[str, str], dict] = {}
        for r in rows:
            if len(r) < 2 or not r[0] or not r[1]:
                continue
            key = (r[0], r[1])
            agg = pairs.setdefault(key, {"src": r[0], "dst": r[1], "packets": 0, "bytes": 0})
            agg["packets"] += 1
            agg["bytes"] += int(r[2]) if len(r) > 2 and r[2].isdigit() else 0
        return [
            {
                "category": "network.conversation",
                "title": f"{c['src']} → {c['dst']}",
                "severity": "info",
                "data": c,
            }
            for c in pairs.values()
        ]

    def _dns(self) -> list[dict]:
        rows = self._fields("dns.flags.response==0", "dns.qry.name")
        findings = []
        for r in rows:
            name = r[0] if r else ""
            if not name:
                continue
            suspicious = bool(_SUSPICIOUS_TLD.search(name) or _LONG_LABEL.search(name))
            findings.append(
                {
                    "category": "network.dns",
                    "title": f"DNS query: {name}",
                    "severity": "medium" if suspicious else "info",
                    "data": {"query": name, "suspicious": suspicious},
                    "indicators": [{"ioc_type": "domain", "value": name, "confidence": 0.6 if suspicious else 0.3}],
                }
            )
        return findings

    def _http(self) -> list[dict]:
        rows = self._fields("http.request", "http.host", "http.request.uri", "http.user_agent")
        findings = []
        for r in rows:
            host = r[0] if len(r) > 0 else ""
            uri = r[1] if len(r) > 1 else ""
            if not host:
                continue
            findings.append(
                {
                    "category": "network.http",
                    "title": _short(f"HTTP request: {host}{uri}"),
                    "severity": "info",
                    "data": {"host": host, "uri": uri, "user_agent": r[2] if len(r) > 2 else ""},
                    "indicators": [{"ioc_type": "url", "value": f"http://{host}{uri}", "confidence": 0.4}],
                }
            )
        return findings

    def _tls(self) -> list[dict]:
        rows = self._fields(
            "tls.handshake.type==1", "tls.handshake.extensions_server_name", "ip.dst"
        )
        findings = []
        for r in rows:
            sni = r[0] if r else ""
            if not sni:
                continue
            inds = [{"ioc_type": "domain", "value": sni, "confidence": 0.4}]
            if len(r) > 1 and _is_public_ip(r[1]):
                inds.append({"ioc_type": "ip", "value": r[1], "confidence": 0.4})
            findings.append(
                {
                    "category": "network.tls",
                    "title": f"TLS SNI: {sni}",
                    "severity": "info",
                    "data": {"sni": sni, "dst": r[1] if len(r) > 1 else ""},
                    "indicators": inds,
                }
            )
        return findings

    def _credentials(self) -> list[dict]:
        """Recover cleartext credentials carried by unencrypted protocols.

        Covers HTTP Basic auth, FTP/POP/IMAP USER+PASS, and SMTP ``AUTH LOGIN``
        (base64). Each is a high-severity finding — leaked credentials on the wire
        are exactly the "important thing" an analyst must see immediately.
        """
        out: list[dict] = []

        def cred(proto: str, user: str, secret: str, dst: str = "") -> dict:
            return {
                "category": "network.credential",
                "title": f"Cleartext credentials ({proto}): {user or '?'}",
                "severity": "high",
                "data": {"protocol": proto, "username": user, "password": secret, "dst": dst},
                "indicators": [{"ioc_type": "credential", "value": f"{proto}:{user}", "confidence": 0.8}],
            }

        # HTTP Basic — "Authorization: Basic <base64(user:pass)>"
        for r in self._fields("http.authorization", "http.authorization", "http.host", "ip.dst"):
            authz = r[0] if r else ""
            if "basic " in authz.lower():
                decoded = _b64(authz.split(None, 1)[-1])
                if ":" in decoded:
                    u, _, p = decoded.partition(":")
                    out.append(cred("HTTP Basic", u, p, r[1] if len(r) > 1 else r[2] if len(r) > 2 else ""))

        # FTP / POP / IMAP USER+PASS, grouped per TCP stream.
        proto_fields = {
            "FTP": ("ftp.request.command", "ftp.request.arg"),
            "POP": ("pop.request.command", "pop.request.parameter"),
            "IMAP": ("imap.request.command", "imap.request.parameter"),
        }
        for proto, (cmd_f, arg_f) in proto_fields.items():
            streams: dict[str, dict[str, str]] = {}
            for r in self._fields(cmd_f, "tcp.stream", cmd_f, arg_f, "ip.dst"):
                stream = r[0] if r else ""
                cmd = (r[1] if len(r) > 1 else "").upper()
                arg = r[2] if len(r) > 2 else ""
                dst = r[3] if len(r) > 3 else ""
                s = streams.setdefault(stream, {"dst": dst})
                if cmd in ("USER", "LOGIN"):
                    s["user"] = arg
                elif cmd in ("PASS",):
                    s["pass"] = arg
            for s in streams.values():
                if s.get("user") or s.get("pass"):
                    out.append(cred(proto, s.get("user", ""), s.get("pass", ""), s.get("dst", "")))

        # SMTP AUTH LOGIN — base64 username then password on consecutive lines.
        smtp = [r[0] for r in self._fields("smtp.req.parameter", "smtp.req.parameter") if r and r[0]]
        decoded = [_b64(x) for x in smtp]
        for i, d in enumerate(decoded):
            if "@" in d and i + 1 < len(decoded) and decoded[i + 1]:
                out.append(cred("SMTP AUTH", d, decoded[i + 1]))
        return out

    def _files(self) -> list[dict]:
        """Objects transferred over HTTP (downloads/uploads) — useful for malware delivery."""
        out: list[dict] = []
        rows = self._fields(
            "http.content_type", "http.host", "http.request.uri",
            "http.content_type", "http.response.code",
        )
        for r in rows:
            host = r[0] if len(r) > 0 else ""
            uri = r[1] if len(r) > 1 else ""
            ctype = r[2] if len(r) > 2 else ""
            if not (host or uri):
                continue
            risky = bool(re.search(r"\.(exe|dll|scr|js|vbs|ps1|jar|hta|bat|cmd|msi|zip|rar|7z)(\?|$)", uri, re.I))
            out.append(
                {
                    "category": "network.file",
                    "title": _short(f"HTTP transfer: {host}{uri}"),
                    "severity": "medium" if risky else "info",
                    "data": {"host": host, "uri": uri, "content_type": ctype, "risky_extension": risky},
                    "indicators": [{"ioc_type": "url", "value": f"http://{host}{uri}", "confidence": 0.5}],
                }
            )
        return out

    def _packets(self) -> list[dict]:
        """The Wireshark-style packet list: No./Time/Source/Destination/Protocol/Length/Info.

        Uses tshark's own column fields (``_ws.col.Protocol`` / ``_ws.col.Info``) so the
        Protocol and Info columns match exactly what Wireshark shows. Capped to bound
        the payload; the full per-packet dissection isn't stored (that needs the pcap).
        """
        cap = int(self.params.get("max_packets", 10000))
        rows = self._fields(
            "",
            "frame.number", "frame.time_relative", "ip.src", "ipv6.src", "eth.src",
            "ip.dst", "ipv6.dst", "eth.dst", "_ws.col.Protocol", "frame.len", "_ws.col.Info",
        )

        def g(r: list[str], i: int) -> str:
            return r[i] if len(r) > i else ""

        packets = []
        for r in rows[:cap]:
            packets.append(
                {
                    "no": g(r, 0),
                    "time": g(r, 1),
                    "src": g(r, 2) or g(r, 3) or g(r, 4),
                    "dst": g(r, 5) or g(r, 6) or g(r, 7),
                    "protocol": g(r, 8),
                    "length": g(r, 9),
                    "info": g(r, 10)[:300],
                }
            )
        truncated = len(rows) > cap
        return [
            {
                "category": "network.packets",
                "title": f"Packet capture: {len(packets)} packets" + (" (truncated)" if truncated else ""),
                "severity": "info",
                "data": {"packets": packets, "total": len(rows), "truncated": truncated},
            }
        ]

    def analyze(self) -> list[dict]:
        extract = self.params.get(
            "extract",
            ["packets", "conversations", "dns", "http", "tls", "credentials", "files", "iocs"],
        )
        phases = [
            ("packets", self._packets),
            ("conversations", self._conversations),
            ("dns", self._dns),
            ("http", self._http),
            ("tls", self._tls),
            ("credentials", self._credentials),
            ("files", self._files),
        ]
        active = [(name, fn) for name, fn in phases if name in extract]
        total = len(active) or 1
        out: list[dict] = []
        for i, (_name, fn) in enumerate(active):
            out += fn()
            self.progress(int(90 * (i + 1) / total))
        return out
