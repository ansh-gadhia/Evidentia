import {
  FileCode2,
  FolderSearch,
  Library,
  ScanSearch,
  ShieldAlert,
  Tags,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useModuleSummary, useMyFindings } from "@/api/hooks";
import { CaseTag } from "@/components/module/CaseTag";
import { SliceNote } from "@/components/module/SliceNote";
import { catTotal, groupByCategory, useCaseMap } from "@/components/module/moduleShared";
import { YaraRuleManager } from "@/components/yara/YaraRuleManager";
import { SeverityBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, MonoCell } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { fmtCell } from "@/lib/utils";
import type { Finding, Severity } from "@/types/api";

type Row = Record<string, unknown>;
const NOTABLE: Severity[] = ["critical", "high"];

function TagChips({ tags }: { tags: unknown }) {
  const list = Array.isArray(tags) ? (tags as string[]) : [];
  if (list.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {list.slice(0, 6).map((t) => (
        <span key={t} className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80">{t}</span>
      ))}
    </div>
  );
}

export function YaraModuleView() {
  const { data: findings, isLoading } = useMyFindings("yara");
  const { data: summary } = useModuleSummary("yara");
  const caseMap = useCaseMap();
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<Finding | null>(null);

  const byCat = useMemo(() => groupByCategory(findings), [findings]);
  const matches = useMemo(() => byCat["yara.match"] ?? [], [byCat]);

  const distinctRules = useMemo(
    () => new Set(matches.map((f) => String((f.data as Row).rule ?? ""))).size,
    [matches],
  );
  const sev = summary?.severity_by_category["yara.match"] ?? {};
  const notableTotal = (sev.critical ?? 0) + (sev.high ?? 0);
  const notableRows = matches.filter((f) => NOTABLE.includes(f.severity));

  if (isLoading) return <ModuleSkeleton />;

  const loaded = (findings ?? []).length;
  if (loaded === 0) {
    return (
      <div className="space-y-8">
        <YaraHeader />
        <Card>
          <EmptyState
            variant="brand"
            icon={ScanSearch}
            title="No YARA scans yet"
            hint={
              <>
                Open a <Link to="/cases" className="text-primary underline">case</Link>, then run a{" "}
                <strong>YARA</strong> job against evidence. Rule matches across all your cases roll up
                here. You can still manage the global rule library below.
              </>
            }
          />
        </Card>
        <div>
          <h2 className="mb-2 text-lg font-semibold">Global rule library</h2>
          <YaraRuleManager />
        </div>
      </div>
    );
  }

  const matchTotal = catTotal(summary, "yara.match");
  const q = search.trim().toLowerCase();
  const visible = q
    ? matches.filter((f) => {
        const d = f.data as Row;
        return [d.rule, d.namespace, (d.tags as string[])?.join(" ")].some((v) =>
          String(v ?? "").toLowerCase().includes(q),
        );
      })
    : matches;

  return (
    <div className="space-y-8">
      <YaraHeader />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard index={0} icon={FolderSearch} label="Cases" value={summary?.cases ?? 0} hint="with YARA scans" />
        <StatCard index={1} icon={ScanSearch} label="Matches" value={matchTotal.toLocaleString()} accent={matchTotal ? "high" : "default"} />
        <StatCard index={2} icon={ShieldAlert} label="High / critical" value={notableTotal} accent={notableTotal ? "critical" : "default"} hint={notableTotal ? "must triage" : undefined} />
        <StatCard index={3} icon={FileCode2} label="Distinct rules hit" value={distinctRules} hint={matchTotal > loaded ? "in loaded slice" : undefined} />
        <StatCard index={4} icon={Library} label="Scans run" value={catTotal(summary, "yara.scan").toLocaleString()} />
        <StatCard index={5} icon={Tags} label="Indicators" value={(summary?.indicators ?? 0).toLocaleString()} hint="rule IOCs" />
      </div>

      <SliceNote loaded={loaded} total={summary?.total ?? 0} noun="YARA findings" />

      {/* Priority signals — high/critical rule hits. */}
      {notableRows.length > 0 && (
        <Card className="border-severity-high/40 bg-severity-high/[0.04]">
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <ShieldAlert className="h-4 w-4 text-severity-high" />
            <CardTitle className="text-sm">
              {notableTotal || notableRows.length} high / critical match{(notableTotal || notableRows.length) > 1 ? "es" : ""}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              maxHeight="max-h-72"
              rows={notableRows}
              rowKey={(f) => f.id}
              onRowClick={setDetail}
              rowClassName={() => "text-severity-high"}
              columns={[
                { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> },
                { key: "sev", header: "Severity", render: (f) => <SeverityBadge severity={f.severity} /> },
                { key: "rule", header: "Rule", render: (f) => <MonoCell>{fmtCell((f.data as Row).rule)}</MonoCell> },
                { key: "ns", header: "Namespace", render: (f) => <MonoCell muted>{fmtCell((f.data as Row).namespace)}</MonoCell> },
                { key: "tags", header: "Tags", render: (f) => <TagChips tags={(f.data as Row).tags} /> },
              ]}
            />
          </CardContent>
        </Card>
      )}

      {/* All matches, attributed to their case. */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Rule matches</h2>
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rule / namespace / tag…"
            aria-label="Search matches"
            className="w-64"
          />
        </div>
        <DataTable
          rows={visible}
          rowKey={(f) => f.id}
          onRowClick={setDetail}
          emptyMessage="No rule matches."
          columns={[
            { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> },
            { key: "sev", header: "Severity", render: (f) => <SeverityBadge severity={f.severity} /> },
            { key: "rule", header: "Rule", render: (f) => <MonoCell>{fmtCell((f.data as Row).rule)}</MonoCell> },
            { key: "ns", header: "Namespace", render: (f) => <MonoCell muted>{fmtCell((f.data as Row).namespace)}</MonoCell> },
            { key: "tags", header: "Tags", render: (f) => <TagChips tags={(f.data as Row).tags} /> },
            { key: "strings", header: "Matched strings", align: "right", render: (f) => <MonoCell muted>{((f.data as Row).matched_strings as unknown[] | undefined)?.length ?? 0}</MonoCell> },
          ]}
          footer={<span>{visible.length} shown · {matchTotal.toLocaleString()} matches across all cases{matchTotal > matches.length ? " (most recent loaded)" : ""} · click a row for detail</span>}
        />
      </div>

      <div>
        <h2 className="mb-2 text-lg font-semibold">Global rule library</h2>
        <YaraRuleManager />
      </div>

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail ? String((detail.data as Row).rule ?? detail.title) : undefined} size="lg">
        {detail && (
          <div className="space-y-3">
            {detail.description && <p className="text-sm">{detail.description}</p>}
            <KeyValueGrid data={detail.data} />
          </div>
        )}
      </Modal>
    </div>
  );
}

function YaraHeader() {
  return (
    <PageHeader
      icon={ScanSearch}
      eyebrow="Module · all cases"
      title="YARA Analysis"
      description="Signature matches aggregated across every case you can access — built-in and custom rules, with per-match severity, tags, and the strings that fired."
    />
  );
}

function ModuleSkeleton() {
  return (
    <div className="space-y-8">
      <YaraHeader />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
