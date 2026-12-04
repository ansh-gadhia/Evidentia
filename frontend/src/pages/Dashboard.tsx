import {
  Activity,
  ArrowRight,
  FolderOpen,
  Gauge,
  LayoutDashboard,
  Plus,
  ShieldAlert,
  Workflow,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useCases, useMyStats } from "@/api/hooks";
import { useAuth } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { cn } from "@/lib/utils";

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function PostureBar({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  const pct = max > 0 ? Math.max(value > 0 ? 8 : 0, (value / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-semibold tabular-nums">{value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-all duration-700", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Dashboard() {
  const { data: cases, isLoading: casesLoading } = useCases();
  const { data: stats } = useMyStats();
  const user = useAuth((s) => s.user);

  const openCases = cases?.filter((c) => c.status !== "closed" && c.status !== "archived").length ?? 0;
  const crit = stats?.critical_findings ?? 0;
  const high = stats?.high_findings ?? 0;
  const recent = [...(cases ?? [])]
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, 6);
  const max = Math.max(crit, high, 1);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={greeting()}
        icon={LayoutDashboard}
        title={user?.email?.split("@")[0] ?? "Investigator"}
        description="Operational overview of your investigations and live analysis pipeline."
        actions={
          <Button asChild>
            <Link to="/cases">
              <Plus className="h-4 w-4" /> New case
            </Link>
          </Button>
        }
      />

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard index={0} label="Open cases" value={openCases} icon={FolderOpen} hint="Active investigations" />
        <StatCard index={1} label="Total cases" value={cases?.length ?? 0} icon={Workflow} loading={casesLoading} hint="Across your workspace" />
        <StatCard
          index={2}
          label="Running jobs"
          value={stats?.running_jobs ?? 0}
          icon={Activity}
          hint="Analyzers in flight"
          accent={(stats?.running_jobs ?? 0) > 0 ? "low" : "default"}
        />
        <StatCard
          index={3}
          label="Critical / high findings"
          value={crit + high}
          icon={ShieldAlert}
          accent={crit > 0 ? "critical" : high > 0 ? "high" : "default"}
          hint="Needs analyst review"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Recent cases */}
        <Card className="animate-fade-up overflow-hidden lg:col-span-2" style={{ animationDelay: "120ms" }}>
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <FolderOpen className="h-4 w-4 text-primary" /> Recent cases
            </div>
            <Link to="/cases" className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-border/50">
            {casesLoading &&
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-5 py-3">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              ))}
            {!casesLoading && recent.length === 0 && (
              <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
                <span className="bg-brand flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-glow-sm">
                  <FolderOpen className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-sm font-medium">No cases yet</p>
                  <p className="text-xs text-muted-foreground">Create your first investigation to get started.</p>
                </div>
                <Button asChild size="sm">
                  <Link to="/cases"><Plus className="h-4 w-4" /> Create case</Link>
                </Button>
              </div>
            )}
            {recent.map((c) => (
              <Link
                key={c.id}
                to={`/cases/${c.id}`}
                className="group flex items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-accent/50"
              >
                <span className="font-mono text-xs text-muted-foreground">{c.number}</span>
                <span className="flex-1 truncate font-medium">{c.title}</span>
                <Badge variant="secondary" className="capitalize">{c.status}</Badge>
                <span className="hidden w-24 text-right text-xs text-muted-foreground sm:block">
                  {new Date(c.created_at).toLocaleDateString()}
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            ))}
          </div>
        </Card>

        {/* Threat posture */}
        <Card className="animate-fade-up space-y-5 p-5" style={{ animationDelay: "190ms" }}>
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Gauge className="h-4 w-4 text-primary" /> Threat posture
          </div>
          <div className="space-y-4">
            <PostureBar label="Critical findings" value={crit} max={max} tone="bg-severity-critical" />
            <PostureBar label="High findings" value={high} max={max} tone="bg-severity-high" />
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Activity className="h-4 w-4" /> Running jobs
              </span>
              <span className="flex items-center gap-2 font-semibold tabular-nums">
                {(stats?.running_jobs ?? 0) > 0 && (
                  <span className="h-2 w-2 animate-glow-pulse rounded-full bg-severity-low" />
                )}
                {stats?.running_jobs ?? 0}
              </span>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {crit + high === 0
              ? "No critical or high-severity findings across your cases. Clean."
              : `${crit + high} finding(s) need analyst attention.`}
          </p>
        </Card>
      </div>
    </div>
  );
}
