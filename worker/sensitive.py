"""Sensitive-data / PII / secret / IOC content scanner.

The disk analyzer (and, in principle, any module with bytes in hand) feeds file
content through :func:`scan_bytes`. We surface the *important* things an analyst
actually cares about — an Aadhaar number, a credit card, a leaked private key, an
email address — as first-class, severity-graded findings instead of leaving them
buried inside a flat file listing.

Design notes
------------
* **Validated, not just matched.** Indian Aadhaar numbers are Verhoeff-checked and
  credit cards are Luhn-checked, so we don't flag every random 12/16-digit string.
  Format-distinctive tokens (PAN, IFSC, AWS keys, PEM blocks) need no checksum.
* **Redaction by default.** True secrets/PII (Aadhaar, cards, SSN, private keys,
  passwords) are stored **masked** in the finding — the analyst opens the file in
  the content viewer to see the value in context. IOC-style hits (email, URL, IP,
  crypto address) are kept in full because they feed the indicators table.
* **Both encodings.** Bytes are scanned as latin-1 (every single byte → char, so
  ASCII inside binary/office files is still caught) and as UTF-16LE (Windows wide
  strings in documents). Hits are de-duplicated across the two passes.
* Pure-Python, no third-party deps — safe to run in the worker sandbox.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field

# Per-file caps so one noisy file can't produce thousands of findings/megabytes.
_MAX_PER_KIND = 50
_MAX_TOTAL = 300
_CONTEXT_PAD = 28


# ── Validators ──────────────────────────────────────────────────────────────
def luhn_valid(num: str) -> bool:
    """Luhn (mod-10) checksum — credit/debit card numbers."""
    if not num.isdigit():
        return False
    digits = [int(d) for d in num]
    odd = digits[-1::-2]
    even = digits[-2::-2]
    total = sum(odd) + sum(sum(divmod(d * 2, 10)) for d in even)
    return total % 10 == 0


# Verhoeff tables (UIDAI uses Verhoeff for the Aadhaar check digit).
_V_D = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9), (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6), (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8), (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2), (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4), (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
_V_P = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9), (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2), (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0), (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5), (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)


def aadhaar_valid(num: str) -> bool:
    """12 digits, first 2-9, Verhoeff check digit valid."""
    if len(num) != 12 or not num.isdigit() or num[0] in "01":
        return False
    c = 0
    for i, ch in enumerate(reversed(num)):
        c = _V_D[c][_V_P[i % 8][int(ch)]]
    return c == 0


def _digits(s: str) -> str:
    return re.sub(r"\D", "", s)


# ── Pattern registry ─────────────────────────────────────────────────────────
@dataclass(frozen=True)
class Pattern:
    kind: str
    label: str
    regex: re.Pattern
    severity: str
    redact: bool = False
    ioc_type: str | None = None
    value_group: int = 0
    normalize: Callable[[str], str] | None = None
    validator: Callable[[str], bool] | None = None
    keep_last: int = 4


PATTERNS: tuple[Pattern, ...] = (
    Pattern(
        "aadhaar", "Aadhaar number",
        re.compile(r"(?<![\d-])([2-9]\d{3}\s?\d{4}\s?\d{4})(?![\d-])"),
        "high", redact=True, normalize=_digits, validator=aadhaar_valid,
    ),
    Pattern(
        "credit_card", "Payment card (Luhn-valid)",
        re.compile(r"(?<![\d-])(\d(?:[ -]?\d){12,18})(?![\d-])"),
        "high", redact=True, normalize=_digits,
        validator=lambda n: 13 <= len(n) <= 19 and luhn_valid(n),
    ),
    Pattern(
        "pan", "Indian PAN (tax ID)",
        re.compile(r"\b([A-Z]{5}[0-9]{4}[A-Z])\b"),
        "high", redact=True, keep_last=2,
    ),
    Pattern(
        "passport_in", "Indian passport no.",
        re.compile(r"\b([A-PR-WYa-pr-wy][1-9]\d\s?\d{4}[1-9])\b"),
        "medium", redact=True,
    ),
    Pattern(
        "ssn_us", "US SSN",
        re.compile(r"(?<!\d)(\d{3}-\d{2}-\d{4})(?!\d)"),
        "medium", redact=True,
    ),
    Pattern(
        "ifsc", "Bank IFSC code",
        re.compile(r"\b([A-Z]{4}0[A-Z0-9]{6})\b"),
        "low",
    ),
    Pattern(
        "private_key", "Private key (PEM)",
        re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----"),
        "critical", redact=True,
    ),
    Pattern(
        "aws_key", "AWS access key ID",
        re.compile(r"\b((?:AKIA|ASIA|AGPA|AIDA)[0-9A-Z]{16})\b"),
        "critical", redact=True, keep_last=4,
    ),
    Pattern(
        "google_api", "Google API key",
        re.compile(r"\b(AIza[0-9A-Za-z_\-]{35})\b"),
        "high", redact=True, keep_last=4,
    ),
    Pattern(
        "slack_token", "Slack token",
        re.compile(r"\b(xox[baprs]-[0-9A-Za-z\-]{10,48})\b"),
        "high", redact=True, keep_last=4,
    ),
    Pattern(
        "jwt", "JSON Web Token",
        re.compile(r"\b(eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{6,})\b"),
        "medium", redact=True, keep_last=6,
    ),
    Pattern(
        "secret_assignment", "Hard-coded credential",
        re.compile(
            r"(?i)\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|token)\b"
            r"\s*[:=]\s*[\"']?([^\s\"';,]{4,80})"
        ),
        "high", redact=True, value_group=1, keep_last=2,
    ),
    Pattern(
        "email", "Email address",
        re.compile(r"\b([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b"),
        "low", ioc_type="email",
    ),
    Pattern(
        "phone_in", "Phone number",
        re.compile(r"(?<!\d)(\+?91[\-\s]?)?([6-9]\d{9})(?!\d)"),
        "low", redact=True, value_group=2, keep_last=3,
    ),
    Pattern(
        "ipv4", "IPv4 address",
        re.compile(
            r"\b((?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d))\b"
        ),
        "low", ioc_type="ip",
    ),
    Pattern(
        "url", "URL",
        re.compile(r"\b(https?://[^\s\"'<>)\]]{4,200})"),
        "low", ioc_type="url",
    ),
    Pattern(
        "crypto_eth", "Ethereum address",
        re.compile(r"\b(0x[a-fA-F0-9]{40})\b"),
        "medium", ioc_type="crypto",
    ),
    Pattern(
        "crypto_btc", "Bitcoin address",
        re.compile(r"\b(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b"),
        "medium", ioc_type="crypto",
    ),
)

_SEV_RANK = {"info": 0, "low": 1, "medium": 2, "high": 3, "critical": 4}


# ── Masking ──────────────────────────────────────────────────────────────────
def _mask(value: str, kind: str, keep_last: int) -> str:
    if kind == "private_key":
        return "PEM private-key block"
    if kind == "email":
        local, _, domain = value.partition("@")
        head = local[0] if local else ""
        return f"{head}{'•' * max(2, len(local) - 1)}@{domain}"
    digits_only = kind in {"aadhaar", "credit_card", "phone_in", "ssn_us"}
    shown = _digits(value) if digits_only else value
    if len(shown) <= keep_last:
        return "•" * len(shown)
    masked = "•" * min(12, len(shown) - keep_last) + shown[-keep_last:]
    # Group card/aadhaar masks in 4s for readability.
    if kind in {"aadhaar", "credit_card"}:
        return " ".join(re.findall(r".{1,4}", masked))
    return masked


@dataclass
class _Acc:
    matches: list[dict] = field(default_factory=list)
    per_kind: dict[str, int] = field(default_factory=dict)
    seen: set = field(default_factory=set)


def _scan_into(text: str, acc: _Acc) -> None:
    for p in PATTERNS:
        if acc.per_kind.get(p.kind, 0) >= _MAX_PER_KIND or len(acc.matches) >= _MAX_TOTAL:
            continue
        for m in p.regex.finditer(text):
            raw = (m.group(p.value_group) or "").strip()
            if not raw:
                continue
            norm = p.normalize(raw) if p.normalize else raw
            if p.validator and not p.validator(norm):
                continue
            dedup = (p.kind, norm)
            if dedup in acc.seen:
                continue
            acc.seen.add(dedup)
            start, end = m.start(p.value_group), m.end(p.value_group)
            ctx = text[max(0, start - _CONTEXT_PAD): end + _CONTEXT_PAD]
            ctx = re.sub(r"\s+", " ", ctx).strip()
            masked = _mask(raw, p.kind, p.keep_last)
            if p.redact:
                ctx = ctx.replace(raw, masked)
            acc.matches.append(
                {
                    "kind": p.kind,
                    "label": p.label,
                    "severity": p.severity,
                    "masked": masked,
                    "context": ctx[:160],
                    "ioc_type": p.ioc_type,
                    # Full value retained ONLY for IOC kinds (they're not secrets).
                    "value": None if p.redact else norm,
                }
            )
            acc.per_kind[p.kind] = acc.per_kind.get(p.kind, 0) + 1
            if acc.per_kind[p.kind] >= _MAX_PER_KIND or len(acc.matches) >= _MAX_TOTAL:
                break


def scan_bytes(data: bytes) -> list[dict]:
    """Scan raw file bytes for sensitive data. Returns a list of match dicts.

    Two passes — latin-1 (catches ASCII anywhere, including inside binaries) and
    UTF-16LE (Windows wide-char text) — de-duplicated by (kind, value).
    """
    if not data:
        return []
    acc = _Acc()
    _scan_into(data.decode("latin-1", "replace"), acc)
    if len(acc.matches) < _MAX_TOTAL and b"\x00" in data[:4096]:
        # Looks like it may hold UTF-16 text; do the wide pass too.
        _scan_into(data.decode("utf-16-le", "ignore"), acc)
    acc.matches.sort(key=lambda mm: -_SEV_RANK.get(mm["severity"], 0))
    return acc.matches


def summarize(matches: list[dict]) -> str:
    """A compact human summary like '2× Aadhaar number, 1× Email address'."""
    counts: dict[str, int] = {}
    labels: dict[str, str] = {}
    for m in matches:
        counts[m["kind"]] = counts.get(m["kind"], 0) + 1
        labels[m["kind"]] = m["label"]
    parts = sorted(counts.items(), key=lambda kv: -_SEV_RANK.get(
        next((m["severity"] for m in matches if m["kind"] == kv[0]), "info"), 0))
    return ", ".join(f"{n}× {labels[k]}" for k, n in parts)


def top_severity(matches: list[dict]) -> str:
    if not matches:
        return "info"
    return max(matches, key=lambda m: _SEV_RANK.get(m["severity"], 0))["severity"]
