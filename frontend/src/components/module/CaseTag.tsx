import { FolderOpen } from "lucide-react";
import { Link } from "react-router-dom";
import type { Case } from "@/types/api";

/**
 * A compact, clickable case badge that deep-links into the owning case. Used in
 * the cross-case module dashboards to attribute each finding row to its
 * investigation.
 */
export function CaseTag({ caseId, caseMap }: { caseId: string; caseMap: Map<string, Case> }) {
  const c = caseMap.get(caseId);
  return (
    <Link
      to={`/cases/${caseId}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex max-w-[14rem] items-center gap-1 truncate rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
      title={c ? `${c.number} · ${c.title}` : caseId}
    >
      <FolderOpen className="h-3 w-3 shrink-0" />
      <span className="truncate">{c?.number ?? "case"}</span>
    </Link>
  );
}
