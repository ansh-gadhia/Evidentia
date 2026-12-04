import { KeyRound, Loader2, Lock, Pencil, Plus, Shield, Trash2, Users } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import {
  useCreateRole,
  useDeleteRole,
  usePermissionCatalog,
  useRoles,
  useUpdateRole,
} from "@/api/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox, Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { PermissionInfo, Role } from "@/types/api";

/* ── Permission picker, grouped by resource ───────────────────────────────── */

function PermissionPicker({
  catalog,
  selected,
  onToggle,
}: {
  catalog: PermissionInfo[];
  selected: Set<string>;
  onToggle: (key: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, PermissionInfo[]>();
    for (const p of catalog) {
      const list = map.get(p.group) ?? [];
      list.push(p);
      map.set(p.group, list);
    }
    return [...map.entries()];
  }, [catalog]);

  return (
    <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
      {groups.map(([group, perms]) => (
        <div key={group}>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            {group}
          </div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {perms.map((p) => (
              <Checkbox
                key={p.key}
                checked={selected.has(p.key)}
                onChange={() => onToggle(p.key)}
                className="items-start text-foreground"
                label={
                  <span className="leading-tight">
                    <span className="font-mono text-xs">{p.key}</span>
                    <span className="block text-[11px] text-muted-foreground">{p.description}</span>
                  </span>
                }
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Create / edit modal ──────────────────────────────────────────────────── */

function RoleFormModal({
  open,
  onClose,
  editing,
  catalog,
}: {
  open: boolean;
  onClose: () => void;
  editing: Role | null;
  catalog: PermissionInfo[];
}) {
  const create = useCreateRole();
  const update = useUpdateRole();
  const mode = editing ? "edit" : "create";

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [perms, setPerms] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setDescription(editing?.description ?? "");
    setPerms(new Set(editing?.permissions ?? []));
  }, [open, editing]);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const nameValid = mode === "edit" || /^[a-z][a-z0-9_]{1,}$/.test(name.trim().toLowerCase());
  const canSubmit = !pending && nameValid;

  const toggle = (key: string) =>
    setPerms((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const permissions = [...perms];
    if (mode === "create") {
      create.mutate(
        { name: name.trim().toLowerCase(), description: description || null, permissions },
        { onSuccess: onClose },
      );
    } else if (editing) {
      update.mutate(
        { id: editing.id, description: description || null, permissions },
        { onSuccess: onClose },
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={
        <span className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          {mode === "create" ? "New role" : `Edit role · ${editing?.name}`}
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Role name</span>
          <Input
            value={name}
            disabled={mode === "edit"}
            onChange={(e) => setName(e.target.value)}
            placeholder="incident_responder"
            className="font-mono"
          />
          {mode === "create" ? (
            <span className="text-xs text-muted-foreground">
              Lowercase letters, numbers, and underscores. Used as a stable identifier.
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">The role name can't be changed.</span>
          )}
        </label>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Description</span>
          <Textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this role is for"
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-sm font-medium">
            Permissions <span className="text-muted-foreground">({perms.size} selected)</span>
          </span>
          <PermissionPicker catalog={catalog} selected={perms} onToggle={toggle} />
        </div>

        {error && <p className="text-sm text-destructive">{problemMessage(error)}</p>}

        <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={!canSubmit}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {mode === "create" ? "Create role" : "Save changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── Role card ────────────────────────────────────────────────────────────── */

function RoleCard({
  role,
  onEdit,
  onDelete,
}: {
  role: Role;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const fullAccess = role.permissions.includes("*");
  return (
    <div className="surface flex flex-col rounded-xl border border-border/70 p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Shield
              className={
                role.name === "admin" ? "h-4 w-4 text-primary" : "h-4 w-4 text-muted-foreground"
              }
            />
            <span className="truncate font-semibold capitalize">
              {role.name.replace(/_/g, " ")}
            </span>
            {role.is_system && (
              <Badge
                variant="outline"
                className="gap-1 border-border/70 text-[10px] text-muted-foreground"
              >
                <Lock className="h-2.5 w-2.5" /> Built-in
              </Badge>
            )}
          </div>
          {role.description && (
            <p className="mt-1 text-xs text-muted-foreground">{role.description}</p>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground">
          <Users className="h-3 w-3" /> {role.user_count ?? 0}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {fullAccess ? (
          <Badge className="gap-1 bg-primary/15 text-primary">
            <KeyRound className="h-3 w-3" /> Full access
          </Badge>
        ) : role.permissions.length === 0 ? (
          <span className="text-xs text-muted-foreground">No permissions</span>
        ) : (
          role.permissions.map((p) => (
            <span
              key={p}
              className="rounded-md border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {p}
            </span>
          ))
        )}
      </div>

      <div className="mt-4 flex items-center justify-end gap-1 border-t border-border/50 pt-3">
        {role.is_system ? (
          <span className="text-[11px] text-muted-foreground">Managed by the system</span>
        ) : (
          <>
            <Button variant="ghost" size="sm" onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Panel ────────────────────────────────────────────────────────────────── */

export function RolesPanel() {
  const { data: roles, isLoading } = useRoles();
  const { data: catalog } = usePermissionCatalog();
  const del = useDeleteRole();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Role | null>(null);
  const [toDelete, setToDelete] = useState<Role | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (r: Role) => {
    setEditing(r);
    setFormOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Roles bundle permissions. Assign them to users on the Users tab. Built-in roles are fixed;
          create custom roles for anything in between.
        </p>
        <Button onClick={openCreate} className="shrink-0">
          <Plus className="h-4 w-4" /> New role
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading roles…
        </div>
      ) : (roles ?? []).length === 0 ? (
        <EmptyState icon={Shield} variant="brand" title="No roles defined" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {roles?.map((r) => (
            <RoleCard
              key={r.id}
              role={r}
              onEdit={() => openEdit(r)}
              onDelete={() => setToDelete(r)}
            />
          ))}
        </div>
      )}

      <RoleFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        catalog={catalog ?? []}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete role"
        confirmLabel="Delete role"
        isPending={del.isPending}
        description={
          <>
            The{" "}
            <span className="font-medium capitalize text-foreground">
              {toDelete?.name.replace(/_/g, " ")}
            </span>{" "}
            role will be permanently removed. Users must be reassigned first.
          </>
        }
        onCancel={() => setToDelete(null)}
        onConfirm={() =>
          toDelete && del.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })
        }
      />
    </div>
  );
}
