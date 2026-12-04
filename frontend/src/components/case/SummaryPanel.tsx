import { AlertTriangle, Cpu, HardDrive, Network, ScanSearch, ShieldAlert, ShieldCheck } from "lucide-react";
import { useCaseSummary } from "@/api/hooks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatBytes } from "@/lib/utils";
import { sensitiveLabel } from "@/lib/sensitive";

const SEV_COLOR: Record<string, string> = {
  critical: "text-severity-critical",
  high: "text-severity-high",
  medium: "text-severity-medium",
  low: "text-severity-low",
  info: "text-muted-foreground",
};

function Metric({ label, value, accent }: { label: string; value: number | string; accent?: string }) {
  return (
    <div className="surface rounded-xl border border-border/70 p-3 shadow-card">
      <div className={cn("text-2xl font-semibold tracking-tight tabular-nums", accent)}>{value}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof HardDrive;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" /> {title}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function SummaryPanel({ caseId }: { caseId: string }) {
  const { data: s, isLoading } = useCaseSummary(caseId);
  if (isLoading)
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[4.5rem] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  if (!s) return <p className="text-sm text-muted-foreground">No summary available.</p>;

  const sev = s.findings.by_severity;
  return (
    <div className="space-y-4">
      {/* Headline metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Evidence items" value={s.evidence.count} />
        <Metric label="Analyses run" value={s.jobs.total} />
        <Metric label="Total findings" value={s.findings.total} />
        <Metric
          label="Critical / high"
          value={(sev.critical ?? 0) + (sev.high ?? 0)}
          accent="text-severity-high"
        />
        <Metric label="IOCs extracted" value={s.iocs.total} />
        <Metric
          label="Sensitive hits"
          value={s.sensitive?.total ?? 0}
          accent={s.sensitive?.total ? "text-severity-high" : undefined}
        />
        <Metric label="YARA matches" value={s.yara.matches} accent={s.yara.matches ? "text-severity-high" : undefined} />
      </div>

      {/* Severity breakdown */}
      <Section title="Findings by severity" icon={ShieldCheck}>
        <div className="flex flex-wrap gap-4">
          {["critical", "high", "medium", "low", "info"].map((k) => (
            <div key={k} className="flex items-baseline gap-1.5">
              <span className={cn("text-lg font-bold", SEV_COLOR[k])}>{sev[k] ?? 0}</span>
              <span className="text-xs capitalize text-muted-foreground">{k}</span>
            </div>
          ))}
          <div className="ml-auto flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>Disk: {s.findings.modules.disk}</span>
            <span>Memory: {s.findings.modules.memory}</span>
            <span>Network: {s.findings.modules.network}</span>
            <span>YARA: {s.findings.modules.yara}</span>
          </div>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Disk */}
        {s.disk.filesystems.length > 0 && (
          <Section title="Disk" icon={HardDrive}>
            <div className="space-y-2 text-sm">
              {s.disk.filesystems.map((fs, i) => (
                <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="font-medium">{fs.fs_type}</span>
                  <span className="text-xs text-muted-foreground">{fs.partition}</span>
                  <span className="ml-auto text-xs">
                    {fs.total} items · {fs.user} user ·{" "}
                    <span className="text-severity-high">{fs.deleted} unallocated</span>
                    {fs.recycle_bin > 0 && (
                      <span className="text-severity-high"> · {fs.recycle_bin} recycle-bin</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* Memory */}
        {(s.memory.processes > 0 || s.memory.os || s.memory.suspicious > 0) && (
          <Section title="Memory" icon={Cpu}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {s.memory.os && (
                <div className="col-span-2 text-xs">
                  OS: <span className="font-medium">{s.memory.os}</span>
                </div>
              )}
              <div>Processes: <span className="font-medium">{s.memory.processes}</span></div>
              <div>Connections: <span className="font-medium">{s.memory.connections}</span></div>
              <div>Services: <span className="font-medium">{s.memory.services}</span></div>
              <div className={s.memory.suspicious ? "text-severity-high" : ""}>
                Suspicious: <span className="font-medium">{s.memory.suspicious}</span>
              </div>
            </div>
          </Section>
        )}

        {/* Sensitive data (PII / secrets) */}
        {(s.sensitive?.total ?? 0) > 0 && (
          <Section title="Sensitive data exposure" icon={ShieldAlert}>
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {s.sensitive.total} hit{s.sensitive.total === 1 ? "" : "s"} across {s.sensitive.files}{" "}
                file{s.sensitive.files === 1 ? "" : "s"}.
              </p>
              <div className="flex flex-wrap gap-2 text-sm">
                {Object.entries(s.sensitive.by_kind)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => (
                    <span
                      key={k}
                      className="rounded border border-severity-high/30 bg-severity-high/10 px-2 py-1 text-xs"
                    >
                      <span className="font-medium">{v}</span> {sensitiveLabel(k)}
                    </span>
                  ))}
              </div>
            </div>
          </Section>
        )}

        {/* Network */}
        {s.findings.modules.network > 0 && (
          <Section title="Network" icon={Network}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <div>Conversations: <span className="font-medium">{s.network.conversations}</span></div>
              <div>DNS: <span className="font-medium">{s.network.dns}</span></div>
              <div>HTTP: <span className="font-medium">{s.network.http}</span></div>
              <div>TLS: <span className="font-medium">{s.network.tls}</span></div>
              <div className={s.network.credentials ? "text-severity-high" : ""}>
                Credentials: <span className="font-medium">{s.network.credentials ?? 0}</span>
              </div>
              <div>Files: <span className="font-medium">{s.network.files ?? 0}</span></div>
            </div>
          </Section>
        )}

        {/* Evidence */}
        <Section title="Evidence" icon={ShieldCheck}>
          <div className="space-y-1 text-sm">
            {s.evidence.items.map((e, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="font-medium">{e.label}</span>
                <span className="text-xs text-muted-foreground">
                  {e.type} · {formatBytes(e.size_bytes)}
                </span>
                <span className={cn("ml-auto text-xs", e.verified ? "text-severity-low" : "text-muted-foreground")}>
                  {e.verified ? "verified" : e.status}
                </span>
              </div>
            ))}
            {s.evidence.count === 0 && <span className="text-xs text-muted-foreground">No evidence.</span>}
          </div>
        </Section>
      </div>

      {/* Notable findings */}
      {s.highlights.length > 0 && (
        <Section title="Notable findings" icon={AlertTriangle}>
          <div className="space-y-1">
            {s.highlights.map((h, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <span className={cn("w-16 shrink-0 text-xs font-semibold uppercase", SEV_COLOR[h.severity])}>
                  {h.severity}
                </span>
                <span className="truncate">{h.title}</span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">{h.category}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {Object.keys(s.iocs.by_type).length > 0 && (
        <Section title="Indicators of compromise" icon={ScanSearch}>
          <div className="flex flex-wrap gap-3 text-sm">
            {Object.entries(s.iocs.by_type).map(([k, v]) => (
              <span key={k} className="rounded bg-muted px-2 py-1 text-xs">
                <span className="font-medium">{v}</span> {k}
              </span>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
