import {
  ArrowRightLeft,
  Boxes,
  FileDown,
  FolderSearch,
  Globe,
  KeyRound,
  Lock,
  Network,
  ScrollText,
  ShieldAlert,
  Waypoints,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useModuleSummary, useMyFindings } from "@/api/hooks";
import { CaseTag } from "@/components/module/CaseTag";
import { SliceNote } from "@/components/module/SliceNote";
import {
  catNonInfo,
  catTotal,
  deriveColumns,
  groupByCategory,
  useCaseMap,
} from "@/components/module/moduleShared";
import { protoTone } from "@/components/case/network/util";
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
import { fmtCell, formatBytes } from "@/lib/utils";
import type { Case, Finding } from "@/types/api";

const CATEGORIES: {
  key: string;
  cat: string;
  label: string;
  icon: typeof Network;
  danger?: boolean;
  preferred: string[];
}[] = [
  { key: "conversation", cat: "network.conversation", label: "Conversations", icon: ArrowRightLeft, preferred: ["src", "dst", "packets", "bytes"] },
  { key: "dns", cat: "network.dns", label: "DNS", icon: Globe, preferred: ["query", "suspicious"] },
  { key: "http", cat: "network.http", label: "HTTP", icon: ScrollText, preferred: ["host", "uri", "user_agent"] },
  { key: "tls", cat: "network.tls", label: "TLS", icon: Lock, preferred: ["sni", "dst"] },
  { key: "credential", cat: "network.credential", label: "Credentials", icon: KeyRound, danger: true, preferred: ["protocol", "username", "password", "dst"] },
  { key: "file", cat: "network.file", label: "Files", icon: FileDown, preferred: ["host", "uri", "content_type", "risky_extension"] },
];

type Row = Record<string, unknown>;
/** A finding's data row plus the case it belongs to (for cross-case tables). */
type CaseRow = { row: Row; caseId: string; finding: Finding };

export function NetworkModuleView() {
  const { data: findings, isLoading } = useMyFindings("network");
  const { data: summary } = useModuleSummary("network");
  const caseMap = useCaseMap();
  const [active, setActive] = useState("conversation");
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);

  const byCat = useMemo(() => groupByCategory(findings), [findings]);

  // Endpoint roll-up (top talkers) across every conversation finding.
  const endpoints = useMemo(() => {
    const acc: Record<string, { packets: number; bytes: number }> = {};
    for (const f of byCat["network.conversation"] ?? []) {
      const d = f.data as Row;
      const bytes = Number(d.bytes) || 0;
      const packets = Number(d.packets) || 0;
      for (const host of [d.src, d.dst]) {
        const h = String(host ?? "");
        if (!h) continue;
        (acc[h] ??= { packets: 0, bytes: 0 }).packets += packets;
        acc[h].bytes += bytes;
      }
    }
    return Object.entries(acc)
      .map(([address, v]) => ({ address, ...v }))
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 12);
  }, [byCat]);

  // Domains/hosts seen across DNS, HTTP, TLS and file transfers.
  const domains = useMemo(() => {
    const acc: Record<string, { hits: number; suspicious: boolean }> = {};
    const add = (name: unknown, suspicious = false) => {
      const n = String(name ?? "").trim();
      if (!n) return;
      const e = (acc[n] ??= { hits: 0, suspicious: false });
      e.hits++;
      e.suspicious ||= suspicious;
    };
    for (const f of byCat["network.dns"] ?? []) add((f.data as Row).query, Boolean((f.data as Row).suspicious));
    for (const f of byCat["network.http"] ?? []) add((f.data as Row).host);
    for (const f of byCat["network.tls"] ?? []) add((f.data as Row).sni);
    for (const f of byCat["network.file"] ?? []) add((f.data as Row).host);
    return Object.entries(acc)
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => Number(b.suspicious) - Number(a.suspicious) || b.hits - a.hits)
      .slice(0, 12);
  }, [byCat]);

  // Exact counts come from the (uncapped) summary; fall back to the loaded slice
  // only for the brief window before the summary query resolves.
  const total = (cat: string) => (summary ? catTotal(summary, cat) : byCat[cat]?.length ?? 0);
  const credCount = total("network.credential");
  const dnsSuspCount = summary ? catNonInfo(summary, "network.dns") : 0;
  const fileRiskyCount = summary ? catNonInfo(summary, "network.file") : 0;
  const iocCount =
    summary?.indicators ?? (findings ?? []).reduce((n, f) => n + (f.indicators?.length ?? 0), 0);

  // Slice-derived rows for the priority tables (a recent sample; see SliceNote).
  const riskyFiles = (byCat["network.file"] ?? []).filter((f) => (f.data as Row).risky_extension);
  const suspiciousDns = (byCat["network.dns"] ?? []).filter((f) => (f.data as Row).suspicious);

  if (isLoading) return <ModuleSkeleton />;

  const loaded = (findings ?? []).length;
  if (loaded === 0) {
    return (
      <div className="space-y-6">
        <NetworkHeader />
        <Card>
          <EmptyState
            variant="brand"
            icon={Network}
            title="No network analysis yet"
            hint={
              <>
                Open a <Link to="/cases" className="text-primary underline">case</Link>, upload a{" "}
                <strong>PCAP/PCAPNG</strong> capture as evidence, and run a{" "}
                <strong>network</strong> (TShark) job. Results across all your cases roll up here.
              </>
            }
          />
        </Card>
      </div>
    );
  }

  // Gate the priority *card* on rows actually present in the loaded slice so it's
  // never empty; the KPI accents above already flag exact totals beyond the slice.
  const credRows = byCat["network.credential"] ?? [];
  const hasPriority = credRows.length > 0 || suspiciousDns.length > 0 || riskyFiles.length > 0;

  return (
    <div className="space-y-6">
      <NetworkHeader />

      {/* At-a-glance KPIs — exact across every case (uncapped summary). */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard index={0} icon={FolderSearch} label="Cases" value={summary?.cases ?? 0} hint="with capture analysis" />
        <StatCard index={1} icon={ArrowRightLeft} label="Conversations" value={total("network.conversation").toLocaleString()} />
        <StatCard index={2} icon={Globe} label="DNS queries" value={total("network.dns").toLocaleString()} hint={dnsSuspCount ? `${dnsSuspCount} suspicious` : undefined} accent={dnsSuspCount ? "low" : "default"} />
        <StatCard index={3} icon={ScrollText} label="HTTP requests" value={total("network.http").toLocaleString()} />
        <StatCard index={4} icon={Lock} label="TLS sessions" value={total("network.tls").toLocaleString()} />
        <StatCard index={5} icon={KeyRound} label="Cleartext creds" value={credCount} accent={credCount ? "critical" : "default"} hint={credCount ? "on the wire" : undefined} />
        <StatCard index={6} icon={FileDown} label="Transfers" value={total("network.file").toLocaleString()} hint={fileRiskyCount ? `${fileRiskyCount} risky` : undefined} accent={fileRiskyCount ? "high" : "default"} />
        <StatCard index={7} icon={Waypoints} label="Indicators" value={iocCount.toLocaleString()} hint="extracted IOCs" />
      </div>

      <SliceNote loaded={(findings ?? []).length} total={summary?.total ?? 0} noun="network findings" />

      {/* Priority signals — the things an analyst must not miss. */}
      {hasPriority && (
        <Card className="border-severity-high/40 bg-severity-high/[0.04]">
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <ShieldAlert className="h-4 w-4 text-severity-high" />
            <CardTitle className="text-sm">Priority signals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {credRows.length > 0 && (
              <PrioritySection title={`${credCount} cleartext credential${credCount > 1 ? "s" : ""} recovered`}
                subtitle="Travelled unencrypted (HTTP Basic, FTP/POP/IMAP, SMTP AUTH) — treat as compromised.">
                <DataTable
                  maxHeight="max-h-64"
                  rows={credRows}
                  rowKey={(f) => f.id}
                  rowClassName={() => "text-severity-high"}
                  columns={[
                    caseColumn(caseMap),
                    { key: "protocol", header: "Protocol", render: (f) => <MonoCell>{fmtCell((f.data as Row).protocol)}</MonoCell> },
                    { key: "username", header: "Username", render: (f) => <MonoCell>{fmtCell((f.data as Row).username)}</MonoCell> },
                    { key: "password", header: "Password", render: (f) => <MonoCell>{fmtCell((f.data as Row).password)}</MonoCell> },
                    { key: "dst", header: "Destination", render: (f) => <MonoCell muted>{fmtCell((f.data as Row).dst)}</MonoCell> },
                  ]}
                />
              </PrioritySection>
            )}
            {suspiciousDns.length > 0 && (
              <PrioritySection title={`${dnsSuspCount || suspiciousDns.length} suspicious DNS quer${(dnsSuspCount || suspiciousDns.length) > 1 ? "ies" : "y"}`}
                subtitle="Long labels or rare TLDs — possible tunneling / DGA / exfil.">
                <div className="flex flex-wrap gap-1.5">
                  {suspiciousDns.slice(0, 40).map((f) => (
                    <span key={f.id} className="rounded-md border border-severity-low/40 bg-severity-low/10 px-2 py-0.5 font-mono text-[11px] text-severity-low">
                      {String((f.data as Row).query)}
                    </span>
                  ))}
                </div>
              </PrioritySection>
            )}
            {riskyFiles.length > 0 && (
              <PrioritySection title={`${fileRiskyCount || riskyFiles.length} risky HTTP transfer${(fileRiskyCount || riskyFiles.length) > 1 ? "s" : ""}`}
                subtitle="Executable / script / archive payloads — common malware delivery.">
                <div className="space-y-1">
                  {riskyFiles.slice(0, 12).map((f) => (
                    <div key={f.id} className="flex items-center gap-2 text-xs">
                      <CaseTag caseId={f.case_id} caseMap={caseMap} />
                      <span className="truncate font-mono text-severity-high">
                        {String((f.data as Row).host)}{String((f.data as Row).uri)}
                      </span>
                    </div>
                  ))}
                </div>
              </PrioritySection>
            )}
          </CardContent>
        </Card>
      )}

      {/* Aggregates: who talked, and to what. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <Boxes className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm">Top talkers</CardTitle>
          </CardHeader>
          <CardContent>
            {endpoints.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No conversation data.</p>
            ) : (
              <div className="space-y-1.5">
                {endpoints.map((e) => (
                  <div key={e.address} className="flex items-center gap-3 text-xs">
                    <span className="w-40 shrink-0 truncate font-mono">{e.address}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary/70" style={{ width: `${bar(e.bytes, endpoints[0].bytes)}%` }} />
                    </div>
                    <span className="w-20 shrink-0 text-right font-mono text-muted-foreground">{formatBytes(e.bytes)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <Globe className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm">Domains &amp; hosts</CardTitle>
          </CardHeader>
          <CardContent>
            {domains.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No hostnames seen.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {domains.map((d) => (
                  <span
                    key={d.name}
                    className={
                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] " +
                      (d.suspicious
                        ? "border-severity-low/40 bg-severity-low/10 text-severity-low"
                        : "border-border/70 text-foreground/80")
                    }
                  >
                    {d.name}
                    <span className="opacity-60">×{d.hits}</span>
                  </span>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Full category explorer — every finding, attributed to its case. */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.filter((c) => (byCat[c.cat]?.length ?? 0) > 0).map((c) => (
            <Chip
              key={c.key}
              active={active === c.key}
              danger={c.danger}
              icon={c.icon}
              count={byCat[c.cat]?.length ?? 0}
              onClick={() => { setActive(c.key); setSearch(""); }}
            >
              {c.label}
            </Chip>
          ))}
        </div>

        {CATEGORIES.filter((c) => c.key === active && (byCat[c.cat]?.length ?? 0) > 0).map((c) => {
          const caseRows: CaseRow[] = (byCat[c.cat] ?? []).map((f) => ({
            row: (f.data ?? {}) as Row,
            caseId: f.case_id,
            finding: f,
          }));
          const cols = deriveColumns(caseRows.map((r) => r.row), c.preferred);
          const q = search.trim().toLowerCase();
          const visible = q
            ? caseRows.filter((r) => cols.some((k) => String(r.row[k] ?? "").toLowerCase().includes(q)))
            : caseRows;
          const columns: DataColumn<CaseRow>[] = [
            { key: "__case", header: "Case", render: (r) => <CaseTag caseId={r.caseId} caseMap={caseMap} /> },
            ...cols.map((k) => ({
              key: k,
              header: k,
              className: "whitespace-nowrap",
              render: (r: CaseRow) =>
                k === "protocol" || k === "user_agent" ? (
                  <span className={protoTone(String(r.row[k] ?? ""))}>{fmtCell(r.row[k])}</span>
                ) : (
                  <MonoCell>{fmtCell(r.row[k])}</MonoCell>
                ),
            })),
          ];
          return (
            <div key={c.key} className="space-y-2">
              <SearchInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${c.label}…`}
                aria-label={`Search ${c.label}`}
                className="w-64"
              />
              <DataTable
                columns={columns}
                rows={visible}
                rowKey={(r) => r.finding.id}
                onRowClick={(r) => setDetail(r.row)}
                isRowActive={(r) => detail === r.row}
                rowClassName={() => (c.danger ? "text-severity-high" : undefined)}
                footer={
                  <span>
                    {visible.length} shown · {total(c.cat).toLocaleString()} {c.label} across all cases
                    {total(c.cat) > caseRows.length ? " (most recent loaded)" : ""} · click a row for detail
                  </span>
                }
              />
            </div>
          );
        })}
      </div>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title="Finding detail" size="md">
        {detail && <KeyValueGrid data={detail} />}
      </Modal>
    </div>
  );
}

function NetworkHeader() {
  return (
    <PageHeader
      icon={Network}
      eyebrow="Module · all cases"
      title="Network Forensics"
      description="TShark-powered capture analysis aggregated across every case you can access — conversations, DNS, HTTP, TLS, recovered credentials, and extracted objects."
    />
  );
}

function PrioritySection({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div>
        <p className="text-xs font-semibold text-severity-high">{title}</p>
        <p className="text-[11px] text-muted-foreground">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

function caseColumn(caseMap: Map<string, Case>): DataColumn<Finding> {
  return { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> };
}

function bar(value: number, max: number): number {
  return max > 0 ? Math.max(3, (value / max) * 100) : 0;
}

function ModuleSkeleton() {
  return (
    <div className="space-y-6">
      <NetworkHeader />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
