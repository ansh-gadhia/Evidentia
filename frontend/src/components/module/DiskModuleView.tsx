import {
  FileSearch,
  FolderSearch,
  HardDrive,
  Layers,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useModuleSummary, useMyFindings } from "@/api/hooks";
import { CaseTag } from "@/components/module/CaseTag";
import { SliceNote } from "@/components/module/SliceNote";
import { catTotal, groupByCategory, useCaseMap } from "@/components/module/moduleShared";
import { DiskBrowser, type RecycleEntry } from "@/components/disk/DiskBrowser";
import { SeverityBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { DataTable, MonoCell } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { fmtCell, formatBytes } from "@/lib/utils";
import type { FileEntry, Finding } from "@/types/api";

type Row = Record<string, unknown>;

export function DiskModuleView() {
  const { data: findings, isLoading } = useMyFindings("disk");
  const { data: summary } = useModuleSummary("disk");
  const caseMap = useCaseMap();
  const [detail, setDetail] = useState<Finding | null>(null);
  const [view, setView] = useState<"filesystems" | "sensitive" | "deleted">("filesystems");

  const byCat = useMemo(() => groupByCategory(findings), [findings]);
  const filesystems = useMemo(() => byCat["disk.filesystem"] ?? [], [byCat]);
  const sensitive = byCat["disk.sensitive"] ?? [];
  const deleted = byCat["disk.deleted_file"] ?? [];

  // File/recycle totals live inside the filesystem findings' JSON, so they're
  // summed from the loaded slice (filesystem findings are few — one per volume).
  const fsCounts = useMemo(() => {
    let files = 0, recycle = 0;
    for (const f of filesystems) {
      const c = (f.data as Row).counts as Record<string, number> | undefined;
      files += c?.total ?? 0;
      recycle += c?.recycle_bin ?? 0;
    }
    return { files, recycle };
  }, [filesystems]);

  if (isLoading) return <ModuleSkeleton />;

  const loaded = (findings ?? []).length;
  if (loaded === 0) {
    return (
      <div className="space-y-6">
        <DiskHeader />
        <Card>
          <EmptyState
            variant="brand"
            icon={HardDrive}
            title="No disk analysis yet"
            hint={
              <>
                Open a <Link to="/cases" className="text-primary underline">case</Link>, upload a{" "}
                <strong>disk image</strong> (E01/RAW/DD/VMDK/VHD), and run a <strong>disk</strong>{" "}
                (Sleuth Kit) job. Filesystems, deleted files, and sensitive data roll up here.
              </>
            }
          />
        </Card>
      </div>
    );
  }

  const sensitiveTotal = catTotal(summary, "disk.sensitive");
  const tabs = [
    { key: "filesystems" as const, label: "Filesystems", icon: HardDrive, count: catTotal(summary, "disk.filesystem") },
    { key: "sensitive" as const, label: "Sensitive data", icon: ShieldAlert, count: sensitiveTotal, danger: true },
    { key: "deleted" as const, label: "Deleted files", icon: Trash2, count: catTotal(summary, "disk.deleted_file") },
  ].filter((t) => t.count > 0 || t.key === "filesystems");

  return (
    <div className="space-y-6">
      <DiskHeader />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard index={0} icon={FolderSearch} label="Cases" value={summary?.cases ?? 0} hint="with disk analysis" />
        <StatCard index={1} icon={Layers} label="Filesystems" value={catTotal(summary, "disk.filesystem").toLocaleString()} hint={`${catTotal(summary, "disk.partition")} partitions`} />
        <StatCard index={2} icon={FileSearch} label="Files listed" value={fsCounts.files.toLocaleString()} />
        <StatCard index={3} icon={Trash2} label="Deleted files" value={catTotal(summary, "disk.deleted_file").toLocaleString()} hint={fsCounts.recycle ? `${fsCounts.recycle} in recycle bin` : undefined} />
        <StatCard index={4} icon={ShieldAlert} label="Sensitive files" value={sensitiveTotal} accent={sensitiveTotal ? "high" : "default"} hint={sensitiveTotal ? "PII / secrets / IOCs" : undefined} />
        <StatCard index={5} icon={FileSearch} label="Timeline events" value={catTotal(summary, "disk.timeline").toLocaleString()} />
      </div>

      <SliceNote loaded={loaded} total={summary?.total ?? 0} noun="disk findings" />

      {/* Priority signals — sensitive data recovered from the media. */}
      {sensitive.length > 0 && (
        <Card className="border-severity-high/40 bg-severity-high/[0.04]">
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <ShieldAlert className="h-4 w-4 text-severity-high" />
            <CardTitle className="text-sm">
              {sensitiveTotal || sensitive.length} file{(sensitiveTotal || sensitive.length) > 1 ? "s" : ""} with sensitive data
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable
              maxHeight="max-h-72"
              rows={sensitive}
              rowKey={(f) => f.id}
              onRowClick={setDetail}
              columns={[
                { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> },
                { key: "sev", header: "Severity", render: (f) => <SeverityBadge severity={f.severity} /> },
                { key: "path", header: "Path", className: "max-w-[24rem] truncate", render: (f) => <MonoCell>{fmtCell((f.data as Row).path)}</MonoCell> },
                { key: "kinds", header: "Kinds", render: (f) => <KindChips data={(f.data as Row).categories} /> },
                { key: "matches", header: "Hits", align: "right", render: (f) => <MonoCell>{fmtCell((f.data as Row).match_count)}</MonoCell> },
                { key: "deleted", header: "Deleted", render: (f) => <MonoCell muted>{(f.data as Row).deleted ? "yes" : "—"}</MonoCell> },
                { key: "size", header: "Size", align: "right", render: (f) => <MonoCell muted>{formatBytes(Number((f.data as Row).size) || 0)}</MonoCell> },
              ]}
              footer={<span>{sensitive.length} shown{sensitiveTotal > sensitive.length ? ` of ${sensitiveTotal} (most recent loaded)` : ""} · click a row for the match detail</span>}
            />
          </CardContent>
        </Card>
      )}

      {/* View switcher */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Chip key={t.key} active={view === t.key} danger={t.danger} icon={t.icon} count={t.count} onClick={() => setView(t.key)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {view === "filesystems" &&
        (filesystems.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No filesystems parsed.</CardContent></Card>
        ) : (
          <div className="space-y-4">
            {filesystems.map((fs) => {
              const d = fs.data as Row;
              const partition = (d.partition as string) || "whole image";
              return (
                <Card key={fs.id}>
                  <CardHeader className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CaseTag caseId={fs.case_id} caseMap={caseMap} />
                      {Boolean(d.evidence_name) && (
                        <span className="text-xs text-muted-foreground">
                          Evidence: <span className="font-medium text-foreground">{String(d.evidence_name)}</span>
                        </span>
                      )}
                    </div>
                    <CardTitle className="text-base">
                      {partition === "whole image" ? "Whole disk image" : partition}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DiskBrowser
                      files={(d.files as unknown as FileEntry[]) ?? []}
                      filesystem={d.filesystem as Record<string, unknown> | undefined}
                      diagnostics={d.diagnostics as Record<string, unknown> | undefined}
                      evidenceId={d.evidence_id as string | undefined}
                      offset={d.offset as number | null | undefined}
                      recycleBin={(d.recycle_bin as unknown as RecycleEntry[]) ?? []}
                      sensitiveIndex={d.sensitive_index as Record<string, Record<string, number>> | undefined}
                    />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ))}

      {view === "sensitive" && (
        <DataTable
          rows={sensitive}
          rowKey={(f) => f.id}
          onRowClick={setDetail}
          emptyMessage="No sensitive-data findings in the loaded slice."
          columns={[
            { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> },
            { key: "sev", header: "Severity", render: (f) => <SeverityBadge severity={f.severity} /> },
            { key: "path", header: "Path", className: "max-w-[26rem] truncate", render: (f) => <MonoCell>{fmtCell((f.data as Row).path)}</MonoCell> },
            { key: "kinds", header: "Kinds", render: (f) => <KindChips data={(f.data as Row).categories} /> },
            { key: "matches", header: "Hits", align: "right", render: (f) => <MonoCell>{fmtCell((f.data as Row).match_count)}</MonoCell> },
          ]}
          footer={<span>{sensitive.length} shown{sensitiveTotal > sensitive.length ? ` of ${sensitiveTotal}` : ""} · click a row for detail</span>}
        />
      )}

      {view === "deleted" && (
        <DataTable
          rows={deleted}
          rowKey={(f) => f.id}
          onRowClick={setDetail}
          emptyMessage="No deleted-file findings in the loaded slice."
          columns={[
            { key: "__case", header: "Case", render: (f) => <CaseTag caseId={f.case_id} caseMap={caseMap} /> },
            { key: "path", header: "Path", className: "max-w-[30rem] truncate", render: (f) => <MonoCell>{fmtCell((f.data as Row).path)}</MonoCell> },
            { key: "size", header: "Size", align: "right", render: (f) => <MonoCell muted>{formatBytes(Number((f.data as Row).size) || 0)}</MonoCell> },
            { key: "inode", header: "Inode", render: (f) => <MonoCell muted>{fmtCell((f.data as Row).inode)}</MonoCell> },
          ]}
          footer={<span>{deleted.length} shown{catTotal(summary, "disk.deleted_file") > deleted.length ? ` of ${catTotal(summary, "disk.deleted_file")} (most recent loaded)` : ""}</span>}
        />
      )}

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.title}
        size={detail?.category === "disk.filesystem" ? "full" : "lg"}
      >
        {detail && <KeyValueGrid data={detail.data} />}
      </Modal>
    </div>
  );
}

/** The per-kind sensitive-data tags (email/ssn/api_key…) as small chips. */
function KindChips({ data }: { data: unknown }) {
  const kinds = data && typeof data === "object" ? Object.keys(data as Record<string, unknown>) : [];
  if (kinds.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {kinds.slice(0, 6).map((k) => (
        <span key={k} className="rounded border border-border/70 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80">{k}</span>
      ))}
    </div>
  );
}

function DiskHeader() {
  return (
    <PageHeader
      icon={HardDrive}
      eyebrow="Module · all cases"
      title="Disk Forensics"
      description="The Sleuth Kit analysis aggregated across every case you can access — filesystems, deleted-file recovery, timelines, and recovered sensitive data."
    />
  );
}

function ModuleSkeleton() {
  return (
    <div className="space-y-6">
      <DiskHeader />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
