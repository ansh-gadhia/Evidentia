import { CheckCircle2, ChevronLeft, Eye, FolderOpen, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCase, useJobs, useSetCaseClosed } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { AnalysisPanel } from "@/components/case/AnalysisPanel";
import { AuditPanel } from "@/components/case/AuditPanel";
import { DiskPanel } from "@/components/case/DiskPanel";
import { EvidencePanel } from "@/components/case/EvidencePanel";
import { FindingsPanel } from "@/components/case/FindingsPanel";
import { MemoryPanel } from "@/components/case/MemoryPanel";
import { NetworkPanel } from "@/components/case/NetworkPanel";
import { NotesPanel } from "@/components/case/NotesPanel";
import { ReportsPanel } from "@/components/case/ReportsPanel";
import { SharingPanel } from "@/components/case/SharingPanel";
import { SummaryPanel } from "@/components/case/SummaryPanel";
import { TimelinePanel } from "@/components/case/TimelinePanel";
import { YaraRuleManager } from "@/components/yara/YaraRuleManager";
import { Skeleton } from "@/components/ui/skeleton";
import { isAdmin, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const STATUS_BADGE: Record<string, string> = {
  open: "border-primary/30 bg-primary/10 text-primary",
  active: "border-primary/30 bg-primary/10 text-primary",
  on_hold: "border-severity-medium/30 bg-severity-medium/10 text-severity-medium",
  closed: "border-border/60 bg-muted/50 text-muted-foreground",
  archived: "border-border/60 bg-muted/50 text-muted-foreground",
};

export function CaseDetail() {
  const { id = "" } = useParams();
  const { data: c, isLoading } = useCase(id);
  const { data: jobs } = useJobs(id);
  const setClosed = useSetCaseClosed(id);
  const user = useAuth((s) => s.user);
  const [tab, setTab] = useState<string>("Summary");

  // Module-specific tabs appear only once that analysis has actually completed.
  const done = (module: string) =>
    (jobs ?? []).some((j) => j.module === module && j.status === "succeeded");

  // Effective per-case access (backend-provided, with a safe client fallback).
  const access =
    c?.access ?? (isAdmin(user) ? "admin" : c?.owner_id === user?.id ? "owner" : "viewer");
  const canManage = access === "owner" || access === "admin";

  const TABS: string[] = [
    "Summary",
    "Evidence",
    "Analysis",
    ...(done("disk") ? ["Disk"] : []),
    ...(done("memory") ? ["Memory"] : []),
    ...(done("network") ? ["Network"] : []),
    "Findings",
    "Timeline",
    "YARA Rules",
    "Reports",
    "Notes",
    "Sharing",
    "Audit Trail",
  ];

  if (isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-10 w-full max-w-2xl" />
      </div>
    );
  if (!c) return <p className="text-muted-foreground">Case not found.</p>;

  return (
    <div className="space-y-6">
      {/* Case header */}
      <div>
        <Link
          to="/cases"
          className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Cases
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="bg-brand flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-glow-sm">
                <FolderOpen className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize",
                  STATUS_BADGE[c.status] ?? STATUS_BADGE.open,
                )}
              >
                {c.status.replace("_", " ")}
              </span>
              <span className="rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {c.number}
              </span>
              {(access === "editor" || access === "viewer") && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-xs font-medium capitalize text-muted-foreground">
                  Shared · {access}
                </span>
              )}
            </div>
            {c.description && (
              <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{c.description}</p>
            )}
          </div>

          {/* Close / reopen the investigation — owner/admin only. */}
          {canManage && (
            <div className="flex shrink-0 items-center gap-2">
              {c.status === "closed" ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setClosed.mutate(false)}
                  disabled={setClosed.isPending}
                >
                  {setClosed.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                  Reopen case
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setClosed.mutate(true)}
                  disabled={setClosed.isPending}
                >
                  {setClosed.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Close case
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* View-only collaborators get a clear banner; the backend also blocks writes. */}
      {access === "viewer" && (
        <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          <Eye className="h-4 w-4 shrink-0" />
          You have view-only access to this case — evidence, analysis, and notes are read-only.
        </div>
      )}

      {/* Tab bar — premium pills with full tablist keyboard semantics */}
      <div
        role="tablist"
        aria-label="Case sections"
        className="glass flex gap-1 overflow-x-auto rounded-xl border border-border/60 p-1.5"
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const i = TABS.indexOf(tab);
          const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
          setTab(next);
          (e.currentTarget.querySelector(`[data-tab="${next}"]`) as HTMLElement | null)?.focus();
        }}
      >
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            data-tab={t}
            aria-selected={t === tab}
            aria-controls="case-tab-panel"
            tabIndex={t === tab ? 0 : -1}
            onClick={() => setTab(t)}
            className={cn(
              "whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition-all duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              t === tab
                ? "bg-brand text-white shadow-glow-sm"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div key={tab} id="case-tab-panel" role="tabpanel" className="animate-fade-in">
        {tab === "Summary" && <SummaryPanel caseId={id} />}
        {tab === "Evidence" && <EvidencePanel caseId={id} />}
        {tab === "Analysis" && <AnalysisPanel caseId={id} />}
        {tab === "Disk" && <DiskPanel caseId={id} />}
        {tab === "Memory" && <MemoryPanel caseId={id} />}
        {tab === "Network" && <NetworkPanel caseId={id} />}
        {tab === "Findings" && <FindingsPanel caseId={id} />}
        {tab === "Timeline" && <TimelinePanel caseId={id} />}
        {tab === "YARA Rules" && <YaraRuleManager caseId={id} />}
        {tab === "Reports" && <ReportsPanel caseId={id} />}
        {tab === "Notes" && <NotesPanel caseId={id} />}
        {tab === "Sharing" && <SharingPanel caseId={id} canManage={canManage} />}
        {tab === "Audit Trail" && <AuditPanel caseId={id} />}
      </div>
    </div>
  );
}
