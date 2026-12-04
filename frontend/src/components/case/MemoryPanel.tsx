import { AlertTriangle, Cpu, Info, Network, ScrollText, TerminalSquare } from "lucide-react";
import { useMemo, useState } from "react";
import { useEvidence, useFindings } from "@/api/hooks";
import { MemoryPluginRunner } from "@/components/case/MemoryPluginRunner";
import { VolResultTable } from "@/components/case/memory/VolResultTable";
import { Card, CardContent } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtCell } from "@/lib/utils";
import { MEMORY_PREFERRED_COLUMNS } from "@/lib/volatilityPlugins";

// Friendly labels/icons for the Volatility plugins the worker runs. Order here also
// determines the tab order (Image/OS info first).
const PLUGINS: Record<string, { label: string; icon: typeof Cpu; danger?: boolean }> = {
  info: { label: "Image / OS info", icon: Info },
  pslist: { label: "Processes", icon: Cpu },
  pstree: { label: "Process tree", icon: Cpu },
  psscan: { label: "Processes (carved)", icon: Cpu },
  psaux: { label: "Process args", icon: TerminalSquare },
  cmdline: { label: "Command lines", icon: TerminalSquare },
  envars: { label: "Env variables", icon: ScrollText },
  getsids: { label: "Process SIDs", icon: ScrollText },
  privileges: { label: "Privileges", icon: ScrollText },
  dlllist: { label: "DLLs", icon: ScrollText },
  handles: { label: "Handles", icon: ScrollText },
  netscan: { label: "Network (scan)", icon: Network },
  netstat: { label: "Network (netstat)", icon: Network },
  sockstat: { label: "Sockets", icon: Network },
  malfind: { label: "Malfind (RWX candidates)", icon: AlertTriangle, danger: true },
  svcscan: { label: "Services", icon: ScrollText },
  modules: { label: "Kernel modules", icon: ScrollText },
  modscan: { label: "Modules (carved)", icon: ScrollText },
  driverscan: { label: "Drivers", icon: ScrollText },
  ssdt: { label: "SSDT hooks", icon: AlertTriangle, danger: true },
  callbacks: { label: "Callbacks", icon: AlertTriangle, danger: true },
  mutantscan: { label: "Mutexes", icon: ScrollText },
  filescan: { label: "Files", icon: ScrollText },
  hivelist: { label: "Registry hives", icon: ScrollText },
  sessions: { label: "Sessions", icon: Cpu },
  vadinfo: { label: "VAD (memory ranges)", icon: ScrollText },
  bash: { label: "Bash history", icon: TerminalSquare },
  lsof: { label: "Open files", icon: ScrollText },
  lsmod: { label: "Loaded modules", icon: ScrollText },
  check_syscall: { label: "Syscall hooks", icon: AlertTriangle, danger: true },
  check_modules: { label: "Hidden modules", icon: AlertTriangle, danger: true },
  tty_check: { label: "TTY hooks", icon: AlertTriangle, danger: true },
  plugin_error: { label: "Plugin errors", icon: AlertTriangle, danger: true },
};

function pluginKey(category: string): string {
  return category.replace(/^memory\./, "");
}

export function MemoryPanel({ caseId }: { caseId: string }) {
  const { data: findings, isLoading } = useFindings(caseId, { module: "memory" });
  const { data: evidence } = useEvidence(caseId);
  const memEvidenceId = evidence?.find((e) => e.evidence_type === "memory")?.id;
  const [active, setActive] = useState<string>("");

  // Group findings into { plugin -> rows[] }.
  const groups = useMemo(() => {
    const g: Record<string, Record<string, unknown>[]> = {};
    for (const f of findings ?? []) {
      const key = pluginKey(f.category);
      (g[key] ??= []).push((f.data ?? {}) as Record<string, unknown>);
    }
    return g;
  }, [findings]);

  const present = Object.keys(groups).sort(
    (a, b) => Object.keys(PLUGINS).indexOf(a) - Object.keys(PLUGINS).indexOf(b),
  );
  const selected = active && groups[active] ? active : present[0] ?? "";
  const rows = useMemo(() => groups[selected] ?? [], [groups, selected]);

  if (isLoading)
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-28 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );

  if (present.length === 0) {
    return (
      <div className="space-y-4">
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No memory sweep yet. Upload a memory dump under <strong>Evidence</strong>, then run a{" "}
            <strong>memory</strong> (Volatility 3) job under <strong>Analysis</strong> — or run any
            plugin directly below.
          </CardContent>
        </Card>
        <MemoryPluginRunner evidenceId={memEvidenceId} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Plugin selector */}
      <div className="flex flex-wrap gap-2">
        {present.map((p) => {
          const meta = PLUGINS[p] ?? { label: p, icon: Cpu };
          return (
            <Chip
              key={p}
              active={p === selected}
              danger={meta.danger}
              icon={meta.icon}
              count={groups[p].length}
              onClick={() => setActive(p)}
            >
              {meta.label}
            </Chip>
          );
        })}
      </div>

      {selected === "info" ? (
        <Card className="p-4">
          <KeyValueGrid
            pairs={rows.map((r) => [String(r.Variable ?? ""), fmtCell(r.Value)] as [string, string])}
          />
        </Card>
      ) : (
        <>
          {selected === "malfind" && (
            <Card className="border-severity-medium/40 bg-severity-medium/5 p-3 text-xs text-muted-foreground">
              <strong className="text-severity-medium">These are candidates, not confirmed malware.</strong>{" "}
              Volatility's <code>malfind</code> flags memory regions that are executable + writable
              (RWX) with no file backing — a common sign of code injection, but also used legitimately
              by JIT runtimes and AV engines. Processes like <code>MsMpEng.exe</code> (Windows
              Defender) and <code>python.exe</code> routinely appear here as false positives. Triage by
              inspecting the process and disassembly.
            </Card>
          )}
          <VolResultTable
            rows={rows}
            preferred={MEMORY_PREFERRED_COLUMNS}
            danger={selected === "malfind"}
            title={PLUGINS[selected]?.label ?? selected}
            emptyMessage="No rows."
          />
        </>
      )}

      <MemoryPluginRunner evidenceId={memEvidenceId} />
    </div>
  );
}
