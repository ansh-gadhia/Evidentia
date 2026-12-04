import {
  Activity,
  AlertTriangle,
  Cpu,
  FolderSearch,
  Info,
  MonitorSmartphone,
  Network,
  ScrollText,
  ShieldAlert,
  TerminalSquare,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useModuleSummary, useMyFindings } from "@/api/hooks";
import { CaseTag } from "@/components/module/CaseTag";
import { SliceNote } from "@/components/module/SliceNote";
import { deriveColumns, groupByCategory, useCaseMap } from "@/components/module/moduleShared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { DataTable, MonoCell, type DataColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { fmtCell } from "@/lib/utils";
import { MEMORY_PREFERRED_COLUMNS } from "@/lib/volatilityPlugins";
import type { Finding } from "@/types/api";

type Row = Record<string, unknown>;
type CaseRow = { row: Row; caseId: string; finding: Finding };

// Compact label/icon metadata for the plugins the worker emits. Anything not
// listed falls back to its raw plugin name.
const PLUGIN_META: Record<string, { label: string; icon: typeof Cpu; danger?: boolean }> = {
  info: { label: "Image / OS info", icon: Info },
  pslist: { label: "Processes", icon: Cpu },
  pstree: { label: "Process tree", icon: Cpu },
  psscan: { label: "Processes (carved)", icon: Cpu },
  cmdline: { label: "Command lines", icon: TerminalSquare },
  psaux: { label: "Process args", icon: TerminalSquare },
  dlllist: { label: "DLLs", icon: ScrollText },
  handles: { label: "Handles", icon: ScrollText },
  netscan: { label: "Network (scan)", icon: Network },
  netstat: { label: "Network (netstat)", icon: Network },
  sockstat: { label: "Sockets", icon: Network },
  malfind: { label: "Malfind (RWX)", icon: AlertTriangle, danger: true },
  svcscan: { label: "Services", icon: ScrollText },
  modules: { label: "Kernel modules", icon: ScrollText },
  ssdt: { label: "SSDT hooks", icon: AlertTriangle, danger: true },
  callbacks: { label: "Callbacks", icon: AlertTriangle, danger: true },
  check_syscall: { label: "Syscall hooks", icon: AlertTriangle, danger: true },
  check_modules: { label: "Hidden modules", icon: AlertTriangle, danger: true },
  tty_check: { label: "TTY hooks", icon: AlertTriangle, danger: true },
  bash: { label: "Bash history", icon: TerminalSquare },
  lsof: { label: "Open files", icon: ScrollText },
  hivelist: { label: "Registry hives", icon: ScrollText },
  filescan: { label: "Files", icon: ScrollText },
  plugin_error: { label: "Plugin errors", icon: TriangleAlert, danger: true },
};

const meta = (k: string) => PLUGIN_META[k] ?? { label: k, icon: ScrollText };
const pluginKey = (category: string) => category.replace(/^memory\./, "");

// Preferred tab order — image info first, malfind pulled up as high-signal.
const ORDER = Object.keys(PLUGIN_META);
const rank = (k: string) => {
  const i = ORDER.indexOf(k);
  return i === -1 ? ORDER.length : i;
};

export function MemoryModuleView() {
  const { data: findings, isLoading } = useMyFindings("memory");
  const { data: summary } = useModuleSummary("memory");
  const caseMap = useCaseMap();
  const [active, setActive] = useState("");
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);

  // Group findings by plugin (memory.<plugin> → rows with case attribution).
  const groups = useMemo(() => {
    const g: Record<string, CaseRow[]> = {};
    for (const f of findings ?? []) {
      const k = pluginKey(f.category);
      (g[k] ??= []).push({ row: (f.data ?? {}) as Row, caseId: f.case_id, finding: f });
    }
    return g;
  }, [findings]);

  const byCat = useMemo(() => groupByCategory(findings), [findings]);

  const osSet = useMemo(() => {
    const s = new Set<string>();
    for (const f of byCat["memory.info"] ?? []) {
      const d = f.data as Row;
      if (String(d.Variable) === "Detected OS" && d.Value) s.add(String(d.Value));
    }
    return s;
  }, [byCat]);

  // Exact counts from the uncapped summary; fall back to the loaded slice only
  // until the summary query resolves.
  const total = (k: string) =>
    summary ? summary.by_category[`memory.${k}`] ?? 0 : groups[k]?.length ?? 0;
  const connections = total("netscan") + total("netstat") + total("sockstat");
  const malfind = total("malfind");
  const errors = total("plugin_error");
  // Rows present in the loaded slice — gate the priority card on these so it's
  // never empty; titles show the exact totals above.
  const malfindRows = groups["malfind"] ?? [];
  const errorRows = groups["plugin_error"] ?? [];

  if (isLoading) return <ModuleSkeleton />;

  const loaded = (findings ?? []).length;
  if (loaded === 0) {
    return (
      <div className="space-y-6">
        <MemoryHeader />
        <Card>
          <EmptyState
            variant="brand"
            icon={Activity}
            title="No memory analysis yet"
            hint={
              <>
                Open a <Link to="/cases" className="text-primary underline">case</Link>, upload a{" "}
                <strong>memory dump</strong> as evidence, and run a <strong>memory</strong>{" "}
                (Volatility 3) job. Process, network, and injection findings roll up here.
              </>
            }
          />
        </Card>
      </div>
    );
  }

  const present = Object.keys(groups)
    .filter((k) => k !== "info" || groups[k].length > 0)
    .sort((a, b) => rank(a) - rank(b));
  const selected = active && groups[active] ? active : present[0] ?? "";
  const rows = groups[selected] ?? [];
  const cols = deriveColumns(rows.map((r) => r.row), MEMORY_PREFERRED_COLUMNS);
  const q = search.trim().toLowerCase();
  const visible = q
    ? rows.filter((r) => cols.some((k) => String(r.row[k] ?? "").toLowerCase().includes(q)))
    : rows;
  const columns: DataColumn<CaseRow>[] = [
    { key: "__case", header: "Case", render: (r) => <CaseTag caseId={r.caseId} caseMap={caseMap} /> },
    ...cols.map((k) => ({
      key: k,
      header: k,
      className: "whitespace-nowrap",
      render: (r: CaseRow) => <MonoCell>{fmtCell(r.row[k])}</MonoCell>,
    })),
  ];
  const selMeta = meta(selected);

  return (
    <div className="space-y-6">
      <MemoryHeader />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard index={0} icon={FolderSearch} label="Cases" value={summary?.cases ?? 0} hint="with memory analysis" />
        <StatCard index={1} icon={MonitorSmartphone} label="OS profiles" value={osSet.size || "—"} hint={osSet.size ? [...osSet].join(", ") : undefined} />
        <StatCard index={2} icon={Cpu} label="Processes" value={total("pslist").toLocaleString()} hint={total("psscan") ? `${total("psscan")} carved` : undefined} />
        <StatCard index={3} icon={Network} label="Connections" value={connections.toLocaleString()} />
        <StatCard index={4} icon={TerminalSquare} label="Command lines" value={total("cmdline").toLocaleString()} />
        <StatCard index={5} icon={ScrollText} label="Services" value={total("svcscan").toLocaleString()} />
        <StatCard index={6} icon={AlertTriangle} label="Malfind (RWX)" value={malfind} accent={malfind ? "critical" : "default"} hint={malfind ? "injection candidates" : undefined} />
        <StatCard index={7} icon={TriangleAlert} label="Plugin errors" value={errors} accent={errors ? "low" : "default"} />
      </div>

      <SliceNote loaded={(findings ?? []).length} total={summary?.total ?? 0} noun="memory findings" />

      {/* Priority signals — injection candidates and failed plugins. */}
      {(malfindRows.length > 0 || errorRows.length > 0) && (
        <Card className="border-severity-high/40 bg-severity-high/[0.04]">
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <ShieldAlert className="h-4 w-4 text-severity-high" />
            <CardTitle className="text-sm">Priority signals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {malfindRows.length > 0 && (
              <div className="space-y-1.5">
                <div>
                  <p className="text-xs font-semibold text-severity-high">{malfind} malfind (RWX) candidate{malfind > 1 ? "s" : ""}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Executable + writable memory with no file backing — a common code-injection sign,
                    but JIT runtimes and AV (e.g. <code>MsMpEng.exe</code>) also appear. Triage by process.
                  </p>
                </div>
                <DataTable
                  maxHeight="max-h-64"
                  rows={malfindRows}
                  rowKey={(r) => r.finding.id}
                  rowClassName={() => "text-severity-high"}
                  onRowClick={(r) => setDetail(r.row)}
                  columns={[
                    { key: "__case", header: "Case", render: (r) => <CaseTag caseId={r.caseId} caseMap={caseMap} /> },
                    ...deriveColumns(malfindRows.map((r) => r.row), ["PID", "Process", "ImageFileName", "Protection"]).map((k) => ({
                      key: k,
                      header: k,
                      className: "whitespace-nowrap",
                      render: (r: CaseRow) => <MonoCell>{fmtCell(r.row[k])}</MonoCell>,
                    })),
                  ]}
                />
              </div>
            )}
            {errorRows.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">{errors} plugin{errors > 1 ? "s" : ""} could not run</p>
                <div className="flex flex-wrap gap-1.5">
                  {errorRows.map((r) => (
                    <span key={r.finding.id} className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2 py-0.5 text-[11px]">
                      <CaseTag caseId={r.caseId} caseMap={caseMap} />
                      <span className="font-mono">{String(r.row.plugin ?? r.finding.title)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Plugin explorer — every plugin's rows, attributed to their case. */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {present.map((k) => {
            const m = meta(k);
            return (
              <Chip
                key={k}
                active={k === selected}
                danger={m.danger}
                icon={m.icon}
                count={groups[k].length}
                onClick={() => { setActive(k); setSearch(""); }}
              >
                {m.label}
              </Chip>
            );
          })}
        </div>

        {selected === "info" ? (
          <Card className="p-4">
            <KeyValueGrid
              pairs={rows.map((r) => [
                `${caseMap.get(r.caseId)?.number ?? "case"} · ${String(r.row.Variable ?? "")}`,
                fmtCell(r.row.Value),
              ] as [string, string])}
            />
          </Card>
        ) : (
          <div className="space-y-2">
            {selMeta.danger && (
              <Card className="border-severity-medium/40 bg-severity-medium/5 p-3 text-xs text-muted-foreground">
                <strong className="text-severity-medium">Hunting signal — candidates, not confirmed malware.</strong>{" "}
                {selMeta.label} flags anti-forensics / injection patterns that also have legitimate causes. Triage each hit.
              </Card>
            )}
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${selMeta.label}…`}
              aria-label={`Search ${selMeta.label}`}
              className="w-64"
            />
            <DataTable
              columns={columns}
              rows={visible}
              rowKey={(r) => r.finding.id}
              onRowClick={(r) => setDetail(r.row)}
              isRowActive={(r) => detail === r.row}
              rowClassName={() => (selMeta.danger ? "text-severity-high" : undefined)}
              footer={
                <span>
                  {visible.length} shown · {total(selected).toLocaleString()} {selMeta.label} rows across all cases
                  {total(selected) > rows.length ? " (most recent loaded)" : ""} · click a row for detail
                </span>
              }
            />
          </div>
        )}
      </div>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title="Finding detail" size="md">
        {detail && <KeyValueGrid data={detail} />}
      </Modal>
    </div>
  );
}

function MemoryHeader() {
  return (
    <PageHeader
      icon={Activity}
      eyebrow="Module · all cases"
      title="Memory Forensics"
      description="Volatility 3 analysis aggregated across every case you can access — processes, network state, command lines, services, and code-injection candidates."
    />
  );
}

function ModuleSkeleton() {
  return (
    <div className="space-y-6">
      <MemoryHeader />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
