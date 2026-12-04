import {
  Crown,
  Eye,
  Loader2,
  Pencil,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import {
  useCaseMembers,
  useRemoveCaseMember,
  useShareCase,
  useUpdateCaseMember,
  useUserDirectory,
} from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import type { CaseAccessLevel, CaseMember } from "@/types/api";

const LEVEL_META: Record<
  string,
  { label: string; icon: typeof Eye; className: string; blurb: string }
> = {
  owner: {
    label: "Owner",
    icon: Crown,
    className: "border-primary/30 bg-primary/10 text-primary",
    blurb: "Full control, incl. sharing and lifecycle",
  },
  admin: {
    label: "Admin",
    icon: ShieldCheck,
    className: "border-primary/30 bg-primary/10 text-primary",
    blurb: "System administrator",
  },
  editor: {
    label: "Editor",
    icon: Pencil,
    className: "border-severity-low/30 bg-severity-low/10 text-severity-low",
    blurb: "Can upload, run analysis, edit findings and notes",
  },
  viewer: {
    label: "Viewer",
    icon: Eye,
    className: "border-border/70 bg-muted/40 text-muted-foreground",
    blurb: "Read-only across every tab",
  },
};

function initials(email: string): string {
  return email.slice(0, 2).toUpperCase();
}

function LevelBadge({ level }: { level: string }) {
  const meta = LEVEL_META[level] ?? LEVEL_META.viewer;
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        meta.className,
      )}
    >
      <Icon className="h-3 w-3" /> {meta.label}
    </span>
  );
}

/* ── Share modal ──────────────────────────────────────────────────────────── */

function ShareModal({
  caseId,
  open,
  onClose,
  members,
}: {
  caseId: string;
  open: boolean;
  onClose: () => void;
  members: CaseMember[];
}) {
  const share = useShareCase(caseId);
  const { data: directory, isLoading } = useUserDirectory();

  const [userId, setUserId] = useState("");
  const [level, setLevel] = useState<CaseAccessLevel>("viewer");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    setUserId("");
    setLevel("viewer");
    setSearch("");
  }, [open]);

  // People who already have access (owner + existing collaborators) aren't offered.
  const taken = useMemo(() => new Set(members.map((m) => m.user_id)), [members]);
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (directory ?? [])
      .filter((u) => !taken.has(u.id))
      .filter(
        (u) =>
          !q || u.email.toLowerCase().includes(q) || (u.full_name ?? "").toLowerCase().includes(q),
      )
      .sort((a, b) => a.email.localeCompare(b.email));
  }, [directory, taken, search]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!userId || share.isPending) return;
    share.mutate({ user_id: userId, access_level: level }, { onSuccess: onClose });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={
        <span className="flex items-center gap-2">
          <Share2 className="h-4 w-4 text-primary" />
          Share case
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <span className="text-sm font-medium">Person</span>
          <SearchInput
            fieldSize="default"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search users by name or email…"
          />
          <div className="max-h-60 space-y-1 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-1.5">
            {isLoading ? (
              <div className="flex items-center gap-2 px-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
              </div>
            ) : candidates.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">
                {search ? "No matching users." : "Everyone already has access."}
              </p>
            ) : (
              candidates.map((u) => {
                const selected = u.id === userId;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setUserId(u.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors",
                      selected ? "bg-primary/10 ring-1 ring-primary/40" : "hover:bg-accent/50",
                    )}
                  >
                    <span className="bg-brand flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white">
                      {initials(u.email)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {u.full_name || u.email}
                      </span>
                      {u.full_name && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {u.email}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Access level</span>
          <Select value={level} onChange={(e) => setLevel(e.target.value as CaseAccessLevel)}>
            <option value="viewer">Viewer — read-only</option>
            <option value="editor">Editor — can contribute</option>
          </Select>
          <span className="text-xs text-muted-foreground">{LEVEL_META[level].blurb}.</span>
        </label>

        {share.error && <p className="text-sm text-destructive">{problemMessage(share.error)}</p>}

        <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={share.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={!userId || share.isPending}>
            {share.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            Share
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── Panel ────────────────────────────────────────────────────────────────── */

export function SharingPanel({ caseId, canManage }: { caseId: string; canManage: boolean }) {
  const { data: members, isLoading } = useCaseMembers(caseId);
  const updateLevel = useUpdateCaseMember(caseId);
  const remove = useRemoveCaseMember(caseId);

  const [shareOpen, setShareOpen] = useState(false);
  const [toRemove, setToRemove] = useState<CaseMember | null>(null);

  const collaborators = (members ?? []).filter((m) => !m.is_owner);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">People with access</h2>
          <p className="text-sm text-muted-foreground">
            {canManage
              ? "Share this case with colleagues as viewers or editors. Only you and administrators can manage access."
              : "You can see who this case is shared with. Only the owner can change access."}
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setShareOpen(true)}>
            <Share2 className="h-4 w-4" /> Share
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading access…
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/60">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Person</th>
                <th className="px-4 py-2.5 font-medium">Access</th>
                {canManage && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {(members ?? []).map((m) => (
                <tr key={m.user_id} className="transition-colors hover:bg-accent/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white shadow-glow-sm">
                        {initials(m.email)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-medium">{m.full_name || m.email}</div>
                        {m.full_name && (
                          <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {canManage && !m.is_owner ? (
                      <Select
                        fieldSize="sm"
                        className="w-32"
                        value={m.access_level}
                        disabled={updateLevel.isPending}
                        onChange={(e) =>
                          updateLevel.mutate({
                            user_id: m.user_id,
                            access_level: e.target.value as CaseAccessLevel,
                          })
                        }
                      >
                        <option value="viewer">Viewer</option>
                        <option value="editor">Editor</option>
                      </Select>
                    ) : (
                      <LevelBadge level={m.access_level} />
                    )}
                  </td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end">
                        {m.is_owner ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setToRemove(m)}
                            aria-label={`Remove ${m.email}`}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!isLoading && collaborators.length === 0 && (
        <EmptyState
          icon={Users}
          variant="brand"
          title="Not shared with anyone yet"
          hint={
            canManage
              ? "Only you (the owner) and administrators can see this case. Share it to collaborate."
              : "Only the owner and administrators have access to this case."
          }
          action={
            canManage ? (
              <Button size="sm" onClick={() => setShareOpen(true)}>
                <Share2 className="h-4 w-4" /> Share case
              </Button>
            ) : undefined
          }
        />
      )}

      <ShareModal
        caseId={caseId}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        members={members ?? []}
      />

      <ConfirmDialog
        open={Boolean(toRemove)}
        title="Remove access"
        confirmLabel="Remove"
        isPending={remove.isPending}
        description={
          <>
            <span className="font-medium text-foreground">{toRemove?.email}</span> will lose access
            to this case and all of its evidence, findings, and reports.
          </>
        }
        onCancel={() => setToRemove(null)}
        onConfirm={() =>
          toRemove && remove.mutate(toRemove.user_id, { onSuccess: () => setToRemove(null) })
        }
      />
    </div>
  );
}
