import { Loader2, Pencil, Plus, ShieldCheck, UserPlus, Users, UserX } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import { useCreateUser, useDeactivateUser, useRoles, useUpdateUser, useUsers } from "@/api/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { useAuth } from "@/lib/auth";
import type { Role, User } from "@/types/api";

function initials(email: string): string {
  return email.slice(0, 2).toUpperCase();
}

/* ── Create / edit modal ──────────────────────────────────────────────────── */

function UserFormModal({
  open,
  onClose,
  roles,
  editing,
  isSelf,
}: {
  open: boolean;
  onClose: () => void;
  roles: Role[];
  editing: User | null;
  isSelf: boolean;
}) {
  const create = useCreateUser();
  const update = useUpdateUser();
  const mode = editing ? "edit" : "create";

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [roleNames, setRoleNames] = useState<string[]>([]);
  const [active, setActive] = useState(true);

  // Reset the form whenever the modal (re)opens for a different target.
  useEffect(() => {
    if (!open) return;
    setEmail(editing?.email ?? "");
    setFullName(editing?.full_name ?? "");
    setPassword("");
    setActive(editing?.is_active ?? true);
    setRoleNames(
      editing
        ? editing.roles.map((r) => r.name)
        : roles.some((r) => r.name === "analyst")
          ? ["analyst"]
          : [],
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const emailValid = /.+@.+/.test(email);
  const passwordValid = password.length === 0 ? mode === "edit" : password.length >= 8;
  const canSubmit =
    !pending && (mode === "edit" || (emailValid && password.length >= 8)) && passwordValid;

  const toggleRole = (name: string) =>
    setRoleNames((prev) =>
      prev.includes(name) ? prev.filter((r) => r !== name) : [...prev, name],
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (mode === "create") {
      create.mutate(
        { email, password, full_name: fullName || null, role_names: roleNames },
        { onSuccess: onClose },
      );
    } else if (editing) {
      update.mutate(
        {
          id: editing.id,
          full_name: fullName || null,
          role_names: roleNames,
          ...(isSelf ? {} : { is_active: active }),
          ...(password ? { password } : {}),
        },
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
          <UserPlus className="h-4 w-4 text-primary" />
          {mode === "create" ? "New user" : `Edit ${editing?.email}`}
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Email</span>
          <Input
            type="email"
            autoComplete="off"
            value={email}
            disabled={mode === "edit"}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="analyst@agency.gov"
          />
          {mode === "edit" && (
            <span className="text-xs text-muted-foreground">
              Email is the login identity and can't be changed.
            </span>
          )}
        </label>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Full name</span>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Jordan Rivera"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium">
            {mode === "create" ? "Temporary password" : "Reset password"}
          </span>
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === "edit" ? "Leave blank to keep current" : "At least 8 characters"}
          />
          {password.length > 0 && password.length < 8 && (
            <span className="text-xs text-destructive">Must be at least 8 characters.</span>
          )}
        </label>

        <div className="space-y-2">
          <span className="text-sm font-medium">Roles</span>
          <div className="grid gap-1.5 rounded-lg border border-border/60 bg-muted/20 p-3 sm:grid-cols-2">
            {roles.length === 0 ? (
              <span className="text-xs text-muted-foreground">No roles defined yet.</span>
            ) : (
              roles.map((r) => (
                <Checkbox
                  key={r.id}
                  checked={roleNames.includes(r.name)}
                  onChange={() => toggleRole(r.name)}
                  className="text-sm text-foreground"
                  label={
                    <span className="capitalize">
                      {r.name.replace(/_/g, " ")}
                      {r.description && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          — {r.description}
                        </span>
                      )}
                    </span>
                  }
                />
              ))
            )}
          </div>
          {roleNames.length === 0 && (
            <span className="text-xs text-muted-foreground">
              No roles selected — the account will have no access until a role is assigned.
            </span>
          )}
        </div>

        {mode === "edit" && (
          <Checkbox
            checked={active}
            disabled={isSelf}
            onChange={(e) => setActive(e.target.checked)}
            label={
              <span className="text-sm text-foreground">
                Account active{isSelf && " (you can't disable your own account)"}
              </span>
            }
          />
        )}

        {error && <p className="text-sm text-destructive">{problemMessage(error)}</p>}

        <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={!canSubmit}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {mode === "create" ? "Create user" : "Save changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ── Panel ────────────────────────────────────────────────────────────────── */

export function UsersPanel() {
  const { data: users, isLoading } = useUsers();
  const { data: roles } = useRoles();
  const update = useUpdateUser();
  const deactivate = useDeactivateUser();
  const currentId = useAuth((s) => s.user?.id);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [toDeactivate, setToDeactivate] = useState<User | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (u: User) => {
    setEditing(u);
    setFormOpen(true);
  };

  const sorted = useMemo(
    () => [...(users ?? [])].sort((a, b) => a.email.localeCompare(b.email)),
    [users],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {users ? `${users.length} account${users.length === 1 ? "" : "s"}` : "Loading accounts…"}
        </p>
        <Button onClick={openCreate}>
          <UserPlus className="h-4 w-4" /> New user
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading users…
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState
          icon={Users}
          variant="brand"
          title="No users yet"
          hint="Create the first analyst account to get started."
          action={
            <Button onClick={openCreate} size="sm">
              <UserPlus className="h-4 w-4" /> New user
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/60">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-4 py-2.5 font-medium">Roles</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {sorted.map((u) => {
                const isSelf = u.id === currentId;
                return (
                  <tr key={u.id} className="transition-colors hover:bg-accent/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white shadow-glow-sm">
                          {initials(u.email)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium">
                            <span className="truncate">{u.full_name || u.email}</span>
                            {isSelf && (
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                YOU
                              </span>
                            )}
                          </div>
                          {u.full_name && (
                            <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {u.roles.length === 0 ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          u.roles.map((r) => (
                            <Badge
                              key={r.id}
                              variant="outline"
                              className="gap-1 border-border/70 capitalize"
                            >
                              {r.name === "admin" && (
                                <ShieldCheck className="h-3 w-3 text-primary" />
                              )}
                              {r.name.replace(/_/g, " ")}
                            </Badge>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-severity-low/30 bg-severity-low/10 px-2.5 py-0.5 text-xs font-semibold text-severity-low">
                          <span className="h-1.5 w-1.5 rounded-full bg-severity-low" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                          <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />{" "}
                          Disabled
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(u)}
                          aria-label={`Edit ${u.email}`}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        {u.is_active ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSelf}
                            onClick={() => setToDeactivate(u)}
                            aria-label={`Deactivate ${u.email}`}
                            className="text-destructive hover:text-destructive"
                          >
                            <UserX className="h-3.5 w-3.5" /> Disable
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={update.isPending}
                            onClick={() => update.mutate({ id: u.id, is_active: true })}
                            aria-label={`Reactivate ${u.email}`}
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Enable
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <UserFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        roles={roles ?? []}
        editing={editing}
        isSelf={editing?.id === currentId}
      />

      <ConfirmDialog
        open={Boolean(toDeactivate)}
        title="Disable account"
        confirmLabel="Disable"
        isPending={deactivate.isPending}
        description={
          <>
            <span className="font-medium text-foreground">{toDeactivate?.email}</span> will no
            longer be able to sign in. Their cases, evidence, and audit history are preserved and
            the account can be re-enabled later.
          </>
        }
        onCancel={() => setToDeactivate(null)}
        onConfirm={() =>
          toDeactivate &&
          deactivate.mutate(toDeactivate.id, { onSuccess: () => setToDeactivate(null) })
        }
      />
    </div>
  );
}
