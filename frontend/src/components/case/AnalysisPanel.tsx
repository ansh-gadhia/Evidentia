import { Activity, FlaskConical, HardDrive, Network, Play, ScanSearch, XCircle } from "lucide-react";
import { useState } from "react";
import { problemMessage } from "@/api/client";
import { useCancelJob, useCreateJob, useEvidence, useJobs } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { JobModule, JobStatus } from "@/types/api";

const MODULES: { value: JobModule; label: string; icon: typeof Network }[] = [
  { value: "network", label: "Network (TShark)", icon: Network },
  { value: "memory", label: "Memory (Volatility 3)", icon: Activity },
  { value: "disk", label: "Disk (The Sleuth Kit)", icon: HardDrive },
  { value: "yara", label: "YARA", icon: ScanSearch },
];

const STATUS_TONE: Record<JobStatus, { text: string; dot: string }> = {
  queued: { text: "text-muted-foreground", dot: "bg-muted-foreground/50" },
  running: { text: "text-severity-medium", dot: "bg-severity-medium animate-glow-pulse" },
  succeeded: { text: "text-severity-low", dot: "bg-severity-low" },
  failed: { text: "text-severity-critical", dot: "bg-severity-critical" },
  cancelled: { text: "text-muted-foreground", dot: "bg-muted-foreground/50" },
};

export function AnalysisPanel({ caseId }: { caseId: string }) {
  const { data: evidence } = useEvidence(caseId);
  const { data: jobs } = useJobs(caseId);
  const createJob = useCreateJob(caseId);
  const cancelJob = useCancelJob(caseId);
  const [evidenceId, setEvidenceId] = useState("");
  const [module, setModule] = useState<JobModule>("network");
  const [error, setError] = useState<string | null>(null);

  const ready = evidence?.filter((e) => e.status === "ready") ?? [];

  const run = () => {
    setError(null);
    createJob.mutate(
      { evidence_id: evidenceId, module },
      { onError: (e) => setError(problemMessage(e)) },
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FlaskConical className="h-4 w-4 text-primary" /> Run analysis
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              value={evidenceId}
              aria-label="Evidence to analyze"
              onChange={(e) => setEvidenceId(e.target.value)}
            >
              <option value="">Select evidence…</option>
              {ready.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label} ({e.evidence_type})
                </option>
              ))}
            </Select>
            <Select
              value={module}
              aria-label="Analysis module"
              onChange={(e) => setModule(e.target.value as JobModule)}
            >
              {MODULES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
            <Button onClick={run} disabled={!evidenceId || createJob.isPending}>
              <Play className="h-4 w-4" /> Run
            </Button>
          </div>
          {ready.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Upload evidence and wait for verification (status “ready”) before running analysis.
            </p>
          )}
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <div className="divide-y divide-border/50">
          <div className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Jobs
          </div>
          {jobs?.length === 0 && (
            <EmptyState
              icon={FlaskConical}
              title="No jobs run yet"
              hint="Pick a verified evidence item and a module above to start the first analysis."
            />
          )}
          {jobs?.map((j) => {
            const tone = STATUS_TONE[j.status];
            return (
              <div key={j.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <span className="font-medium capitalize">{j.module}</span>
                  <span className="text-muted-foreground"> · {j.analyzer}</span>
                  <div className="text-xs text-muted-foreground">
                    {new Date(j.created_at).toLocaleString()}
                    {j.error ? ` · ${j.error}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {j.status === "running" && (
                    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                      {j.progress > 0 ? (
                        <div
                          className="bg-brand h-full rounded-full transition-all"
                          style={{ width: `${j.progress}%` }}
                        />
                      ) : (
                        // No granular progress from the analyzer — animated indeterminate
                        // bar so it's clearly working, not stalled.
                        <div className="bg-brand h-full w-2/5 animate-indeterminate rounded-full" />
                      )}
                    </div>
                  )}
                  <span className={cn("flex items-center gap-1.5 text-xs font-semibold capitalize", tone.text)}>
                    <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} />
                    {j.status}
                  </span>
                  {(j.status === "queued" || j.status === "running") && (
                    <Button variant="ghost" size="icon" onClick={() => cancelJob.mutate(j.id)} aria-label="Cancel">
                      <XCircle className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
