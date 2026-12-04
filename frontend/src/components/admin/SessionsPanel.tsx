import {
  Ban,
  Globe,
  Laptop,
  Loader2,
  LogIn,
  MonitorSmartphone,
  ShieldAlert,
  ShieldX,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  useLoginEvents,
  useRevokeSession,
  useRevokeUserSessions,
  useSessions,
} from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { cn, fmtTimestamp } from "@/lib/utils";
import type { SessionStatus, UserSession } from "@/types/api";

const STATUS_META: Record<SessionStatus, { label: string; dot: string; text: string }> = {
  active: { label: "Active", dot: "bg-severity-low", text: "text-severity-low border-severity-low/30 bg-severity-low/10" },
  inactive: { label: "Inactive", dot: "bg-amber-500", text: "text-amber-500 border-amber-500/30 bg-amber-500/10" },
  logged_out: { label: "Logged out", dot: "bg-muted-foreground/60", text: "text-muted-foreground border-border/70 bg-muted/40" },
  revoked: { label: "Revoked", dot: "bg-severity-high", text: "text-severity-high border-severity-high/30 bg-severity-high/10" },
  expired: { label: "Expired", dot: "bg-muted-foreground/60", text: "text-muted-foreground border-border/70 bg-muted/40" },
};

const FILTERS: { key: SessionStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "logged_out", label: "Logged out" },
  { key: "revoked", label: "Revoked" },
  { key: "expired", label: "Expired" },
];

function StatusBadge({ status }: { status: SessionStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold", m.text)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
      {m.label}
    </span>
  );
}

/** "3m ago" / "2h ago" / "5d ago" from an ISO instant. */
function relTime(iso: string): string {
  const then = new Date(iso).getTime();
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function SessionsPanel() {
  const { data: sessions, isLoading } = useSessions();
  const { data: events } = useLoginEvents();
  const revoke = useRevokeSession();
  const revokeAll = useRevokeUserSessions();
  const currentUserId = useAuth((s) => s.user?.id);

  const [filter, setFilter] = useState<SessionStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [toRevoke, setToRevoke] = useState<UserSession | null>(null);
  const [toRevokeAll, setToRevokeAll] = useState<UserSession | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const s of sessions ?? []) c[s.status] = (c[s.status] ?? 0) + 1;
    return c;
  }, [sessions]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (sessions ?? []).filter((s) => {
      if (filter !== "all" && s.status !== filter) return false;
      if (!q) return true;
      return [s.user_email, s.user_name, s.ip_address, s.device].some((v) =>
        String(v ?? "").toLowerCase().includes(q),
      );
    });
  }, [sessions, filter, search]);

  const activeCount = (counts.active ?? 0) + (counts.inactive ?? 0);

  return (
    <div className="space-y-8">
      {/* ── Sessions ─────────────────────────────────────────────────────── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <MonitorSmartphone className="h-5 w-5 text-primary" /> Login sessions
            </h2>
            <p className="text-sm text-muted-foreground">
              Every sign-in, where it came from, and whether it's still live. Revoke to force a logout.
            </p>
          </div>
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user / IP / device…"
            aria-label="Search sessions"
            className="w-64"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <Chip
              key={f.key}
              active={filter === f.key}
              count={f.key === "all" ? sessions?.length ?? 0 : counts[f.key] ?? 0}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Chip>
          ))}
          <span className="ml-auto text-xs text-muted-foreground">
            {activeCount} live session{activeCount === 1 ? "" : "s"}
          </span>
        </div>

        {isLoading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading sessions…
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={MonitorSmartphone}
            variant="subtle"
            title="No sessions match"
            hint={sessions?.length ? "Try a different filter or search." : "No one has signed in yet."}
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/60">
            <table className="w-full min-w-[52rem] text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">User</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 font-medium">Device</th>
                  <th className="px-4 py-2.5 font-medium">Signed in</th>
                  <th className="px-4 py-2.5 font-medium">Last seen</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {visible.map((s) => {
                  const live = s.status === "active" || s.status === "inactive";
                  return (
                    <tr key={s.id} className="transition-colors hover:bg-accent/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 font-medium">
                          <span className="truncate">{s.user_name || s.user_email}</span>
                          {s.is_current && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              THIS SESSION
                            </span>
                          )}
                        </div>
                        {s.user_name && <div className="truncate text-xs text-muted-foreground">{s.user_email}</div>}
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                          <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                          {s.ip_address ?? "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Laptop className="h-3.5 w-3.5" />
                          {s.device}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground" title={fmtTimestamp(s.created_at)}>
                        {relTime(s.created_at)}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground" title={fmtTimestamp(s.last_seen_at)}>
                        {relTime(s.last_seen_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={!live || s.is_current}
                            onClick={() => setToRevoke(s)}
                            aria-label={`Revoke session for ${s.user_email}`}
                            className="text-destructive hover:text-destructive disabled:text-muted-foreground"
                            title={s.is_current ? "Use the top-right logout to end your own session" : undefined}
                          >
                            <ShieldX className="h-3.5 w-3.5" /> Revoke
                          </Button>
                          {live && s.user_id !== currentUserId && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setToRevokeAll(s)}
                              aria-label={`Log out all sessions for ${s.user_email}`}
                            >
                              <Ban className="h-3.5 w-3.5" /> All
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
      </section>

      {/* ── Login log ────────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <LogIn className="h-5 w-5 text-primary" /> Login log
          </h2>
          <p className="text-sm text-muted-foreground">
            Recent sign-in attempts — successful and failed — with source IP.
          </p>
        </div>
        {events && events.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-border/60">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-4 py-2.5 font-medium">Result</th>
                  <th className="px-4 py-2.5 font-medium">Account</th>
                  <th className="px-4 py-2.5 font-medium">Source IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {events.map((e, i) => (
                  <tr key={i} className={cn("transition-colors hover:bg-accent/30", !e.success && "bg-severity-high/[0.04]")}>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground" title={fmtTimestamp(e.timestamp)}>
                      {relTime(e.timestamp)}
                    </td>
                    <td className="px-4 py-2.5">
                      {e.success ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-severity-low">
                          <LogIn className="h-3.5 w-3.5" /> Success
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-severity-high">
                          <ShieldAlert className="h-3.5 w-3.5" /> Failed
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{e.email ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{e.ip_address ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={LogIn} variant="subtle" title="No login events yet" />
        )}
      </section>

      <ConfirmDialog
        open={Boolean(toRevoke)}
        title="Revoke session"
        confirmLabel="Revoke"
        isPending={revoke.isPending}
        description={
          <>
            End the session for{" "}
            <span className="font-medium text-foreground">{toRevoke?.user_email}</span>{" "}
            from <span className="font-mono">{toRevoke?.ip_address ?? "unknown IP"}</span>. Their
            tokens stop working on the next request and they'll have to sign in again.
          </>
        }
        onCancel={() => setToRevoke(null)}
        onConfirm={() =>
          toRevoke && revoke.mutate(toRevoke.id, { onSuccess: () => setToRevoke(null) })
        }
      />

      <ConfirmDialog
        open={Boolean(toRevokeAll)}
        title="Log out everywhere"
        confirmLabel="Log out all"
        isPending={revokeAll.isPending}
        description={
          <>
            Revoke <span className="font-medium text-foreground">every</span> live session for{" "}
            <span className="font-medium text-foreground">{toRevokeAll?.user_email}</span>. They'll
            be signed out on all devices immediately.
          </>
        }
        onCancel={() => setToRevokeAll(null)}
        onConfirm={() =>
          toRevokeAll &&
          revokeAll.mutate(toRevokeAll.user_id, { onSuccess: () => setToRevokeAll(null) })
        }
      />
    </div>
  );
}
