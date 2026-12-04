import { ArrowRight, FolderOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useCases, useCreateCase, useDeleteCase } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Case, CaseStatus } from "@/types/api";

const STATUS_TONE: Record<CaseStatus, string> = {
  open: "border-severity-low/40 bg-severity-low/10 text-severity-low",
  active: "border-primary/40 bg-primary/10 text-primary",
  on_hold: "border-severity-medium/40 bg-severity-medium/10 text-severity-medium",
  closed: "border-border bg-muted text-muted-foreground",
  archived: "border-border bg-muted text-muted-foreground",
};

function StatusPill({ status }: { status: CaseStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize",
        STATUS_TONE[status] ?? STATUS_TONE.open,
      )}
    >
      {status.replace("_", " ")}
    </span>
  );
}

export function Cases() {
  const { data: cases, isLoading } = useCases();
  const createCase = useCreateCase();
  const deleteCase = useDeleteCase();
  const [title, setTitle] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Case | null>(null);

  const submit = () => title && createCase.mutate({ title }, { onSuccess: () => setTitle("") });

  return (
    <div className="space-y-7">
      <PageHeader
        icon={FolderOpen}
        eyebrow="Investigations"
        title="Cases"
        description="All investigations you can access. Create a case to begin acquiring and analyzing evidence."
      />

      <Card className="p-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="New case title…"
            aria-label="New case title"
            className="h-11 flex-1"
          />
          <Button disabled={!title || createCase.isPending} onClick={submit} className="h-11">
            <Plus className="h-4 w-4" /> Create case
          </Button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="grid grid-cols-12 gap-2 border-b border-border/60 bg-muted/30 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <div className="col-span-2">Number</div>
          <div className="col-span-5">Title</div>
          <div className="col-span-2">Status</div>
          <div className="col-span-2">Created</div>
          <div className="col-span-1" />
        </div>

        <div className="divide-y divide-border/50">
          {isLoading &&
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="grid grid-cols-12 items-center gap-2 px-5 py-3.5">
                <Skeleton className="col-span-2 h-4 w-20" />
                <Skeleton className="col-span-5 h-4 w-2/3" />
                <Skeleton className="col-span-2 h-5 w-16 rounded-full" />
                <Skeleton className="col-span-2 h-4 w-20" />
              </div>
            ))}

          {!isLoading && cases?.length === 0 && (
            <EmptyState
              icon={FolderOpen}
              variant="brand"
              title="No cases yet"
              hint="Create your first case using the field above."
              className="py-16"
            />
          )}

          {cases?.map((c) => (
            <div
              key={c.id}
              className="group grid grid-cols-12 items-center gap-2 px-5 py-3 text-sm transition-colors hover:bg-accent/40"
            >
              <Link to={`/cases/${c.id}`} className="contents">
                <div className="col-span-2 font-mono text-xs text-muted-foreground">{c.number}</div>
                <div className="col-span-5 truncate font-medium group-hover:text-primary">{c.title}</div>
                <div className="col-span-2">
                  <StatusPill status={c.status} />
                </div>
                <div className="col-span-2 text-muted-foreground">
                  {new Date(c.created_at).toLocaleDateString()}
                </div>
              </Link>
              <div className="col-span-1 flex items-center justify-end gap-1">
                <Link
                  to={`/cases/${c.id}`}
                  className="text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:text-primary"
                  aria-label="Open case"
                >
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label="Delete case"
                  onClick={() => setPendingDelete(c)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete case ${pendingDelete?.number}?`}
        description="This permanently removes the case along with its evidence, findings, jobs, and reports."
        isPending={deleteCase.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) deleteCase.mutate(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
