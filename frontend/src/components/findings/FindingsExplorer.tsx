import { ChevronRight, ShieldQuestion } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { DiskBrowser, type RecycleEntry } from "@/components/disk/DiskBrowser";
import { SensitiveMatchesTable, type SensitiveMatch } from "@/components/disk/SensitiveMatchesTable";
import { SeverityBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import type { FileEntry, Finding, Severity } from "@/types/api";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];

function SensitiveDetail({ finding }: { finding: Finding }) {
  const matches = (finding.data?.matches ?? []) as SensitiveMatch[];
  return (
    <div className="space-y-2 rounded-lg bg-muted/30 px-4 py-3 text-sm">
      <div className="font-mono text-xs text-muted-foreground">{String(finding.data?.path ?? "")}</div>
      <SensitiveMatchesTable matches={matches} />
    </div>
  );
}

function FindingDetail({ finding }: { finding: Finding }) {
  // The disk filesystem finding renders as an Autopsy-style file browser.
  if (finding.category === "disk.filesystem" && Array.isArray(finding.data?.files)) {
    return (
      <div className="rounded-lg bg-muted/30 px-4 py-3">
        <DiskBrowser
          files={finding.data.files as unknown as FileEntry[]}
          filesystem={finding.data.filesystem as Record<string, unknown> | undefined}
          diagnostics={finding.data.diagnostics as Record<string, unknown> | undefined}
          evidenceId={finding.data.evidence_id as string | undefined}
          offset={finding.data.offset as number | null | undefined}
          recycleBin={finding.data.recycle_bin as unknown as RecycleEntry[] | undefined}
          sensitiveIndex={
            finding.data.sensitive_index as Record<string, Record<string, number>> | undefined
          }
        />
      </div>
    );
  }
  // PII / secrets / IOC hits inside a file render as a compact match table.
  if (finding.category === "disk.sensitive" && Array.isArray(finding.data?.matches)) {
    return <SensitiveDetail finding={finding} />;
  }
  return (
    <div className="space-y-3 rounded-lg bg-muted/30 px-4 py-3">
      {finding.description && <p className="text-sm">{finding.description}</p>}
      <KeyValueGrid data={finding.data} />
      {finding.indicators?.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Indicators
          </div>
          <div className="flex flex-wrap gap-1">
            {finding.indicators.map((i) => (
              <span key={i.id} className="rounded-md border border-border/70 px-2 py-0.5 font-mono text-xs">
                {i.ioc_type}: {i.value}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function FindingsExplorer({
  findings,
  isLoading,
  emptyHint = "No findings yet. Run an analysis to populate results.",
}: {
  findings?: Finding[];
  isLoading?: boolean;
  emptyHint?: ReactNode;
}) {
  const [filter, setFilter] = useState<Severity | "all">("all");
  const [openFinding, setOpenFinding] = useState<Finding | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    (findings ?? []).forEach((f) => (c[f.severity] = (c[f.severity] ?? 0) + 1));
    return c;
  }, [findings]);

  const visible = (findings ?? []).filter((f) => filter === "all" || f.severity === filter);

  if (isLoading)
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-20 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip active={filter === "all"} count={findings?.length ?? 0} onClick={() => setFilter("all")}>
          All
        </Chip>
        {SEVERITIES.map((s) => (
          <Chip
            key={s}
            active={filter === s}
            disabled={!counts[s]}
            count={counts[s] ?? 0}
            onClick={() => setFilter(s)}
            className="capitalize"
          >
            {s}
          </Chip>
        ))}
      </div>

      <Card>
        {visible.length === 0 ? (
          <EmptyState icon={ShieldQuestion} title="No findings" hint={emptyHint} />
        ) : (
          <div className="divide-y divide-border/50">
            <div className="grid grid-cols-12 gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <div className="col-span-1" />
              <div className="col-span-2">Severity</div>
              <div className="col-span-3">Category</div>
              <div className="col-span-6">Title</div>
            </div>
            {visible.map((f) => (
              <button
                key={f.id}
                onClick={() => setOpenFinding(f)}
                className="grid w-full grid-cols-12 items-center gap-2 px-4 py-2 text-left text-sm transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
              >
                <div className="col-span-1 text-muted-foreground">
                  <ChevronRight className="h-4 w-4" />
                </div>
                <div className="col-span-2">
                  <SeverityBadge severity={f.severity} />
                </div>
                <div className="col-span-3 truncate font-mono text-xs">{f.category}</div>
                <div className="col-span-6 truncate">{f.title}</div>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(openFinding)}
        onClose={() => setOpenFinding(null)}
        title={openFinding?.title}
        size={openFinding?.category === "disk.filesystem" ? "full" : "lg"}
      >
        {openFinding && <FindingDetail finding={openFinding} />}
      </Modal>
    </div>
  );
}
