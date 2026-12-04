import {
  ChevronRight,
  FilePlus2,
  FileSearch,
  FolderPlus,
  KeyRound,
  type LucideIcon,
  Pencil,
  Play,
  ScanSearch,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useState } from "react";
import { useAudit } from "@/api/hooks";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import type { AuditLog } from "@/types/api";

// Map each audited action to a human-readable description + an icon, so the trail
// reads like a story instead of opaque event codes.
const ACTIONS: Record<string, { label: string; icon: LucideIcon }> = {
  "auth.login": { label: "Signed in", icon: KeyRound },
  "case.create": { label: "Created the case", icon: FolderPlus },
  "case.update": { label: "Updated case details", icon: Pencil },
  "case.delete": { label: "Deleted the case", icon: Trash2 },
  "case.member.add": { label: "Added a case member", icon: UserPlus },
  "evidence.init": { label: "Started an evidence upload", icon: FilePlus2 },
  "evidence.complete": { label: "Finished upload — hashing & verification started", icon: ShieldCheck },
  "evidence.delete": { label: "Deleted evidence", icon: Trash2 },
  "evidence.view_file": { label: "Viewed file content from an image", icon: FileSearch },
  "evidence.search": { label: "Searched a disk image", icon: FileSearch },
  "evidence.memory_plugin": { label: "Ran a Volatility plugin", icon: Play },
  "evidence.net_export": { label: "Exported network objects", icon: FilePlus2 },
  "job.create": { label: "Started an analysis job", icon: Play },
  "job.cancel": { label: "Cancelled an analysis job", icon: Trash2 },
  "report.create": { label: "Generated a report", icon: FilePlus2 },
  "yara.rule.create": { label: "Added a YARA rule", icon: ScanSearch },
  "yara.rule.delete": { label: "Deleted a YARA rule", icon: Trash2 },
};

const KEY_LABELS: Record<string, string> = {
  label: "Label", status: "Status", inode: "Inode", filename: "File", module: "Module",
  name: "Name", title: "Title", format: "Format", evidence_type: "Type", plugin: "Plugin",
  query: "Query", mode: "Mode", scope: "Scope", proto: "Protocol",
};

function detailPairs(extra: Record<string, unknown>): [string, string][] {
  return Object.entries(extra)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .map(([k, v]) => [KEY_LABELS[k] ?? k, String(v)]);
}

function actionMeta(e: AuditLog) {
  return ACTIONS[e.action] ?? { label: e.action, icon: FileSearch };
}

export function AuditPanel({ caseId }: { caseId: string }) {
  const { data: events } = useAudit(caseId);
  const [selected, setSelected] = useState<AuditLog | null>(null);

  const meta = selected ? actionMeta(selected) : null;
  const pairs = selected ? detailPairs(selected.extra ?? {}) : [];

  return (
    <>
      <Card>
        <div className="divide-y">
          <div className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Audit trail
          </div>
          {events?.length === 0 && (
            <EmptyState
              icon={ShieldCheck}
              title="No audit entries"
              hint="Every action on this case — uploads, jobs, views, exports — is recorded here."
            />
          )}
          {events?.map((e) => {
            const m = actionMeta(e);
            const Icon = m.icon;
            return (
              <button
                key={e.id}
                onClick={() => setSelected(e)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate text-sm">
                  <span className="font-medium">{m.label}</span>
                  {typeof e.extra?.filename === "string" && (
                    <span className="font-mono text-foreground"> — {e.extra.filename}</span>
                  )}
                  {e.resource_label && <span className="text-muted-foreground"> ({e.resource_label})</span>}
                </span>
                {e.actor_email && (
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{e.actor_email}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      </Card>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={meta?.label} size="md">
        {selected && meta && (
          <KeyValueGrid
            columns={1}
            pairs={[
              ["What", meta.label],
              ["Who", selected.actor_email ?? "system / unknown"],
              ...(selected.resource_label || selected.resource_type
                ? ([["On", selected.resource_label ?? selected.resource_type]] as [string, string][])
                : []),
              ...pairs,
              ...(selected.ip_address ? ([["From IP", selected.ip_address]] as [string, string][]) : []),
              ["When", new Date(selected.created_at).toLocaleString()],
            ]}
          />
        )}
      </Modal>
    </>
  );
}
