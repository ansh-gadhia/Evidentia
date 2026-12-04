"""Memory forensics adapter (Volatility 3).

Capabilities: process list/tree, DLL analysis, network connections, command-line
extraction, malware indicators. Volatility 3 is invoked with ``-r json`` so output
is machine-parseable, and the OS plugin namespace is selected from job params.
"""

from __future__ import annotations

import contextlib
import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from app.core.config import settings

from analyzers.base import AnalyzerError, BaseAnalyzer

# Map a friendly plugin name to its Volatility 3 plugin path, per OS namespace.
# A broad sweep of Volatility 3 plugins so a single memory job extracts as much as
# possible: image metadata, processes (live + carved), DLLs/handles/privileges,
# network, services/drivers/modules, kernel hooks, registry, and injection.
# Per-plugin failures are tolerated (recorded, not fatal) and rows are capped.
_PLUGIN_MAP: dict[str, dict[str, str]] = {
    "windows": {
        "info": "windows.info.Info",
        "pslist": "windows.pslist.PsList",
        "pstree": "windows.pstree.PsTree",
        "psscan": "windows.psscan.PsScan",
        "cmdline": "windows.cmdline.CmdLine",
        "envars": "windows.envars.Envars",
        "getsids": "windows.getsids.GetSIDs",
        "privileges": "windows.privileges.Privs",
        "dlllist": "windows.dlllist.DllList",
        "handles": "windows.handles.Handles",
        "netscan": "windows.netscan.NetScan",
        "netstat": "windows.netstat.NetStat",
        "malfind": "windows.malfind.Malfind",
        # ── Malware hunting / anti-forensics detection ──
        "psxview": "windows.psxview.PsXView",
        "ldrmodules": "windows.ldrmodules.LdrModules",
        "hollowprocesses": "windows.hollowprocesses.HollowProcesses",
        "suspicious_threads": "windows.suspicious_threads.SuspiciousThreads",
        "skeleton_key_check": "windows.skeleton_key_check.Skeleton_Key_Check",
        "unhooked_syscalls": "windows.unhooked_system_calls.unhooked_system_calls",
        "svcdiff": "windows.svcdiff.SvcDiff",
        # ── Attacker activity / execution evidence ──
        "cmdscan": "windows.cmdscan.CmdScan",
        "consoles": "windows.consoles.Consoles",
        "userassist": "windows.registry.userassist.UserAssist",
        "shimcache": "windows.shimcachemem.ShimcacheMem",
        "amcache": "windows.registry.amcache.Amcache",
        "scheduled_tasks": "windows.scheduled_tasks.ScheduledTasks",
        # ── Services / drivers / kernel ──
        "svcscan": "windows.svcscan.SvcScan",
        "modules": "windows.modules.Modules",
        "modscan": "windows.modscan.ModScan",
        "driverscan": "windows.driverscan.DriverScan",
        "ssdt": "windows.ssdt.SSDT",
        "callbacks": "windows.callbacks.Callbacks",
        "mutantscan": "windows.mutantscan.MutantScan",
        "filescan": "windows.filescan.FileScan",
        "hivelist": "windows.registry.hivelist.HiveList",
        "sessions": "windows.sessions.Sessions",
        "vadinfo": "windows.vadinfo.VadInfo",
    },
    "linux": {
        "pslist": "linux.pslist.PsList",
        "pstree": "linux.pstree.PsTree",
        "psaux": "linux.psaux.PsAux",
        "bash": "linux.bash.Bash",
        "lsof": "linux.lsof.Lsof",
        "lsmod": "linux.lsmod.Lsmod",
        "sockstat": "linux.sockstat.Sockstat",
        "malfind": "linux.malfind.Malfind",
        "check_syscall": "linux.check_syscall.Check_syscall",
        "check_modules": "linux.check_modules.Check_modules",
        "tty_check": "linux.tty_check.tty_check",
    },
}

# Plugins whose hits are inherently higher-severity.
_HIGH_SEVERITY = {
    "malfind", "ssdt", "callbacks", "check_syscall", "check_modules",
    "psxview", "hollowprocesses", "suspicious_threads", "skeleton_key_check",
    "unhooked_syscalls", "svcdiff", "ldrmodules",
}

# Cap rows embedded per plugin so a giant filescan/handles output can't flood the DB.
_ROW_CAP = 3000


class VolatilityAnalyzer(BaseAnalyzer):
    tool = "volatility3"

    def _vol_env(self) -> dict[str, str]:
        """Point Volatility at a persistent symbol cache so kernel symbols (esp.
        downloaded Windows PDBs) are resolved once and reused on every later run."""
        cache = getattr(self, "_cache_env_cached", None)
        if cache is None:
            try:
                Path(settings.VOLATILITY_CACHE_DIR).mkdir(parents=True, exist_ok=True)
                cache = {"XDG_CACHE_HOME": settings.VOLATILITY_CACHE_DIR}
            except OSError:
                cache = {}
            self._cache_env_cached = cache
        return cache

    def _detect_os(self) -> str:
        os_param = self.params.get("os", "auto")
        if os_param != "auto":
            return os_param
        # Probe Windows first (fast `windows.info`); fall back to banner detection.
        # This first run also warms the symbol cache for the parallel sweep below.
        with contextlib.suppress(Exception):  # detection is best-effort
            info = self.run(
                [settings.VOLATILITY_BIN, "-q", "-r", "json", "-f", str(self.evidence_path),
                 "windows.info.Info"],
                timeout=600,
                env=self._vol_env(),
            )
            if info.returncode == 0 and info.stdout.strip() not in ("", "[]"):
                return "windows"
        with contextlib.suppress(Exception):
            banners = self.run(
                [settings.VOLATILITY_BIN, "-q", "-r", "json", "-f", str(self.evidence_path),
                 "banners.Banners"],
                timeout=600,
                env=self._vol_env(),
            )
            if "Linux" in banners.stdout:
                return "linux"
            if "Darwin" in banners.stdout or "Mac OS" in banners.stdout:
                return "mac"
        return "windows"

    def _run_plugin(self, plugin_path: str) -> list[dict]:
        argv = [settings.VOLATILITY_BIN, "-q", "-r", "json", "-f",
                str(self.evidence_path), plugin_path]
        result = self.run(argv, env=self._vol_env())
        if result.returncode != 0:
            raise AnalyzerError(f"volatility {plugin_path} failed: {result.stderr[:500]}")
        try:
            return json.loads(result.stdout) if result.stdout.strip() else []
        except json.JSONDecodeError as exc:
            raise AnalyzerError(f"could not parse volatility json for {plugin_path}") from exc

    def _collect(
        self, findings: list[dict], name: str, rows: list[dict] | None, err: str | None
    ) -> None:
        """Turn one plugin's result (or error) into normalized findings."""
        if err is not None:
            findings.append(
                {
                    "category": "memory.plugin_error",
                    "title": f"Plugin {name} could not run",
                    "severity": "low",
                    "description": err[:1000],
                    "data": {"plugin": name, "error": err[:1000]},
                }
            )
            return
        rows = rows or []
        severity = "high" if name in _HIGH_SEVERITY else "info"
        for row in rows[:_ROW_CAP]:
            findings.append(
                {
                    "category": f"memory.{name}",
                    "title": self._row_title(name, row),
                    "severity": severity,
                    "data": row,
                    "indicators": self._row_indicators(name, row),
                }
            )
        if len(rows) > _ROW_CAP:
            findings.append(
                {
                    "category": f"memory.{name}",
                    "title": f"{name}: showing first {_ROW_CAP} of {len(rows)} rows (truncated)",
                    "severity": "info",
                    "data": {"_truncated": True, "total_rows": len(rows), "shown": _ROW_CAP},
                }
            )

    def _run_one(self, name: str, plugin_path: str) -> tuple[str, list[dict] | None, str | None]:
        try:
            return name, self._run_plugin(plugin_path), None
        except AnalyzerError as exc:
            return name, None, str(exc)

    def analyze(self) -> list[dict]:
        os_ns = self._detect_os()
        plugin_map = _PLUGIN_MAP.get(os_ns, _PLUGIN_MAP["windows"])
        requested = self.params.get("plugins", list(plugin_map.keys()))
        self.progress(5)  # OS detected (and symbol cache warmed)

        runnable = [n for n in requested if plugin_map.get(n)]
        total = len(runnable) or 1
        findings: list[dict] = [
            {
                "category": "memory.info",
                "title": f"Detected OS: {os_ns}",
                "severity": "info",
                "data": {"Variable": "Detected OS", "Value": os_ns},
            }
        ]
        if not runnable:
            return findings

        done = 0
        # Warm the symbol cache with the first plugin (sequential), so the parallel
        # workers below all hit a populated cache instead of racing to build it.
        first = runnable[0]
        name, rows, err = self._run_one(first, plugin_map[first])
        self._collect(findings, name, rows, err)
        done += 1
        self.progress(5 + int(85 * done / total))

        rest = runnable[1:]
        if rest:
            workers = max(1, min(int(settings.MEMORY_PLUGIN_CONCURRENCY), len(rest)))
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(self._run_one, n, plugin_map[n]) for n in rest]
                for fut in as_completed(futures):
                    name, rows, err = fut.result()
                    self._collect(findings, name, rows, err)
                    done += 1
                    self.progress(5 + int(85 * done / total))  # 5 → 90 across plugins
        return findings

    @staticmethod
    def _row_title(plugin: str, row: dict) -> str:
        name = row.get("ImageFileName") or row.get("COMM") or row.get("Process") or ""
        pid = row.get("PID", "")
        if plugin == "netscan":
            return f"Connection {row.get('ForeignAddr', '')}:{row.get('ForeignPort', '')}"
        if plugin == "cmdline":
            return f"Cmdline PID {pid}: {str(row.get('Args', ''))[:120]}"
        return f"{plugin} {name} (PID {pid})".strip()

    @staticmethod
    def _row_indicators(plugin: str, row: dict) -> list[dict]:
        inds = []
        if plugin == "netscan":
            addr = row.get("ForeignAddr")
            if addr and addr not in ("*", "0.0.0.0", "::"):  # noqa: S104 - literal filter, not a bind
                inds.append({"ioc_type": "ip", "value": addr, "confidence": 0.5})
        return inds
