"""YARA adapter.

Capabilities: built-in rules, custom rules, scan management. Rules are compiled
with the ``yara-python`` binding (no shelling out) and matched against the
evidence. Sources come from two places:

  * **Built-in rulesets** — ``.yar`` files bundled with the worker under
    ``BUILTIN_YARA_DIR`` (and any operator-provided rulesets under
    ``YARA_RULES_DIR``), selected by name via the ``rulesets`` param.
  * **Custom rules** — validated rule sources fetched from the database by the
    YARA task and injected as ``params["custom_sources"]`` (a {name: source} map).

Every source is namespaced so matches can be attributed to their ruleset.
"""

from __future__ import annotations

from pathlib import Path

from app.core.config import settings
from app.services.yara_rules import compile_sources
from analyzers.base import AnalyzerError, BaseAnalyzer


class YaraAnalyzer(BaseAnalyzer):
    tool = "yara"

    def _builtin_sources(self) -> dict[str, str]:
        """Read selected built-in/operator rulesets into a {namespace: source} map."""
        sources: dict[str, str] = {}
        roots = [Path(settings.BUILTIN_YARA_DIR), Path(settings.YARA_RULES_DIR)]
        for name in self.params.get("rulesets", ["builtin"]):
            for root in roots:
                candidate = root / name
                files: list[Path] = []
                if candidate.is_dir():
                    files = sorted(candidate.glob("**/*.yar")) + sorted(candidate.glob("**/*.yara"))
                elif candidate.with_suffix(".yar").is_file():
                    files = [candidate.with_suffix(".yar")]
                for f in files:
                    try:
                        sources[f"{name}__{f.stem}"] = f.read_text(encoding="utf-8", errors="ignore")
                    except OSError:
                        continue
        return sources

    def _custom_sources(self) -> dict[str, str]:
        # Injected by the YARA task from the DB; keys are already namespaced.
        return dict(self.params.get("custom_sources", {}))

    def analyze(self) -> list[dict]:
        sources = {**self._builtin_sources(), **self._custom_sources()}
        if not sources:
            raise AnalyzerError("no YARA rules available for the requested scan")

        rules = compile_sources(sources)
        self.progress(15)  # rules compiled; scanning is the long phase
        matches = rules.match(str(self.evidence_path), timeout=settings.ANALYSIS_JOB_TIMEOUT)
        self.progress(90)  # scan complete

        findings: list[dict] = []
        for m in matches:
            meta = dict(getattr(m, "meta", {}) or {})
            sev = str(meta.get("severity", "medium")).lower()
            severity = sev if sev in {"info", "low", "medium", "high", "critical"} else "medium"
            string_ids = sorted({s.identifier for s in getattr(m, "strings", [])})[:50]
            findings.append(
                {
                    "category": "yara.match",
                    "title": f"YARA match: {m.rule}",
                    "description": meta.get("description"),
                    "severity": severity,
                    "data": {
                        "rule": m.rule,
                        "namespace": getattr(m, "namespace", ""),
                        "tags": list(getattr(m, "tags", [])),
                        "meta": meta,
                        "matched_strings": string_ids,
                    },
                    "indicators": [{"ioc_type": "yara_rule", "value": m.rule, "confidence": 0.8}],
                }
            )

        # A summary finding so an empty scan is still a recorded result.
        findings.append(
            {
                "category": "yara.scan",
                "title": f"YARA scan complete: {len(matches)} match(es) across {len(sources)} rule file(s)",
                "severity": "high" if matches else "info",
                "data": {"match_count": len(matches), "ruleset_count": len(sources)},
            }
        )
        return findings
