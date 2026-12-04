import { ChevronRight, Eye, FileWarning, ShieldAlert, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { SeverityBadge } from "@/components/ui/badge";
import { FileContentViewer } from "@/components/disk/FileContentViewer";
import { SensitiveMatchesTable, type SensitiveMatch } from "@/components/disk/SensitiveMatchesTable";
import { cn } from "@/lib/utils";
import { SENSITIVE_TONE, SENSITIVE_TONE_DEFAULT, sensitiveLabel } from "@/lib/sensitive";
import type { Finding, Severity } from "@/types/api";

type Match = SensitiveMatch;

const SEV_RANK: Record<string, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };

function Chip({ kind, count }: { kind: string; count: number }) {
  return (
    <span className={cn("rounded border px-2 py-0.5 text-xs font-medium", SENSITIVE_TONE[kind] ?? SENSITIVE_TONE_DEFAULT)}>
      {sensitiveLabel(kind)}
      <span className="ml-1 opacity-70">×{count}</span>
    </span>
  );
}

export function SensitiveDataPanel({ findings }: { findings: Finding[] }) {
  const [selected, setSelected] = useState<Finding | null>(null);
  const [preview, setPreview] = useState(false);
  const [kindFilter, setKindFilter] = useState<string | null>(null);

  // Case-wide totals per category (for the headline chips).
  const totals = useMemo(() => {
    const t: Record<string, { count: number; severity: Severity }> = {};
    for (const f of findings) {
      const cats = (f.data?.categories ?? {}) as Record<string, number>;
      const matches = (f.data?.matches ?? []) as Match[];
      const sevByKind: Record<string, Severity> = {};
      for (const m of matches) sevByKind[m.kind] = m.severity;
      for (const [kind, n] of Object.entries(cats)) {
        t[kind] ??= { count: 0, severity: sevByKind[kind] ?? ("low" as Severity) };
        t[kind].count += n;
      }
    }
    return t;
  }, [findings]);

  const sortedFindings = useMemo(
    () =>
      [...findings]
        .filter((f) => !kindFilter || Boolean((f.data?.categories as Record<string, number>)?.[kindFilter]))
        .sort((a, b) => (SEV_RANK[b.severity] ?? 0) - (SEV_RANK[a.severity] ?? 0)),
    [findings, kindFilter],
  );

  if (findings.length === 0) return null;

  const grandTotal = Object.values(totals).reduce((s, t) => s + t.count, 0);
  const chipOrder = Object.entries(totals).sort(
    (a, b) => (SEV_RANK[b[1].severity] ?? 0) - (SEV_RANK[a[1].severity] ?? 0) || b[1].count - a[1].count,
  );

  return (
    <Card className="overflow-hidden border-severity-high/40">
      <div className="flex flex-wrap items-center gap-2 border-b bg-severity-high/5 px-3 py-2">
        <ShieldAlert className="h-4 w-4 text-severity-high" />
        <span className="text-sm font-semibold">
          Sensitive data exposure — {grandTotal} hit{grandTotal === 1 ? "" : "s"} across {findings.length}{" "}
          file{findings.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Category chips double as filters */}
      <div className="flex flex-wrap gap-1.5 border-b px-3 py-2">
        <button
          onClick={() => setKindFilter(null)}
          className={cn(
            "rounded border px-2 py-0.5 text-xs font-medium",
            kindFilter === null ? "bg-primary text-primary-foreground" : "hover:bg-accent",
          )}
        >
          All
        </button>
        {chipOrder.map(([kind, t]) => (
          <button key={kind} onClick={() => setKindFilter(kindFilter === kind ? null : kind)}>
            <span className={cn(kindFilter === kind && "ring-2 ring-primary/50", "inline-block rounded")}>
              <Chip kind={kind} count={t.count} />
            </span>
          </button>
        ))}
      </div>

      <div className="max-h-[28rem] divide-y overflow-auto">
        {sortedFindings.map((f) => {
          const d = f.data ?? {};
          const cats = (d.categories ?? {}) as Record<string, number>;
          return (
            <button
              key={f.id}
              onClick={() => {
                setSelected(f);
                setPreview(false);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
            >
              <ChevronRight className="h-4 w-4 shrink-0" />
              <SeverityBadge severity={f.severity} />
              {d.deleted ? (
                <Trash2 className="h-3.5 w-3.5 shrink-0 text-severity-high" />
              ) : (
                <FileWarning className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="break-all font-mono text-xs">{String(d.path ?? "")}</span>
              <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-1">
                {Object.entries(cats).map(([kind, n]) => (
                  <Chip key={kind} kind={kind} count={n} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {(() => {
        const d = selected?.data ?? {};
        const matches = (d.matches ?? []) as Match[];
        const inode = String(d.inode ?? "");
        const evidenceId = d.evidence_id as string | undefined;
        const offset = d.offset as number | null | undefined;
        return (
          <Modal
            open={Boolean(selected)}
            onClose={() => setSelected(null)}
            title={String(d.path ?? "Sensitive data")}
            size="xl"
          >
            {selected && (
              <div className="space-y-2">
                <SensitiveMatchesTable matches={matches} tone />
                {Boolean(d.truncated) && (
                  <p className="text-[11px] text-muted-foreground">
                    Showing first {matches.length} of {String(d.match_count)} hits in this file.
                  </p>
                )}
                {evidenceId && inode && (
                  <div>
                    <button
                      onClick={() => setPreview((p) => !p)}
                      className="flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-accent"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {preview ? "Hide file content" : "View file content / hex"}
                    </button>
                    {preview && (
                      <div className="mt-2">
                        <FileContentViewer
                          evidenceId={evidenceId}
                          inode={inode}
                          offset={offset}
                          fileName={String(d.name ?? "")}
                        />
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Values are masked here for safety — open the file content to see them in context.
                </p>
              </div>
            )}
          </Modal>
        );
      })()}
    </Card>
  );
}
