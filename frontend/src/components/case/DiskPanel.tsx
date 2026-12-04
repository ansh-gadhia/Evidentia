import { HardDrive } from "lucide-react";
import { useEvidence, useFindings } from "@/api/hooks";
import { DiskBrowser, type RecycleEntry } from "@/components/disk/DiskBrowser";
import { SensitiveDataPanel } from "@/components/disk/SensitiveDataPanel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { FileEntry } from "@/types/api";

export function DiskPanel({ caseId }: { caseId: string }) {
  const { data: findings, isLoading } = useFindings(caseId, { module: "disk" });
  const { data: evidence } = useEvidence(caseId);
  const filesystems = (findings ?? []).filter((f) => f.category === "disk.filesystem");
  const sensitive = (findings ?? []).filter((f) => f.category === "disk.sensitive");

  const evidenceLabel = (id?: string, fallback?: string): string => {
    const ev = evidence?.find((e) => e.id === id);
    if (ev) return `${ev.label} (${ev.format})`;
    return fallback ?? "unknown evidence";
  };

  // A concise "which partition" descriptor — the detailed counts live in the
  // browser toolbar, so the header doesn't repeat them.
  const partitionTitle = (data: Record<string, unknown>): string => {
    const part = (data.partition as string) || "";
    if (!part || part === "whole image") return "Whole disk image";
    return part.charAt(0).toUpperCase() + part.slice(1);
  };

  if (isLoading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );

  if (filesystems.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          No disk analyzed yet. Upload a disk image under <strong>Evidence</strong>, wait for it to
          reach <code>ready</code>, then run a <strong>disk</strong> job under <strong>Analysis</strong>.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sensitive data (PII / secrets / IOCs) found inside files — surfaced up top. */}
      <SensitiveDataPanel findings={sensitive} />
      {sensitive.length === 0 && (
        <Card>
          <CardContent className="py-3 text-center text-xs text-muted-foreground">
            Content scan ran — no PII or secrets (Aadhaar, cards, keys, etc.) were detected in the
            scanned files. Sensitive matches, when found, appear highlighted here.
          </CardContent>
        </Card>
      )}

      {filesystems.map((fs) => (
        <Card key={fs.id}>
          <CardHeader className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <HardDrive className="h-3.5 w-3.5" />
              <span>
                Evidence:{" "}
                <span className="font-medium text-foreground">
                  {evidenceLabel(
                    fs.data.evidence_id as string | undefined,
                    fs.data.evidence_name as string | undefined,
                  )}
                </span>
              </span>
            </div>
            <CardTitle className="text-base">{partitionTitle(fs.data)}</CardTitle>
          </CardHeader>
          <CardContent>
            <DiskBrowser
              files={(fs.data.files as unknown as FileEntry[]) ?? []}
              filesystem={fs.data.filesystem as Record<string, unknown> | undefined}
              diagnostics={fs.data.diagnostics as Record<string, unknown> | undefined}
              evidenceId={fs.data.evidence_id as string | undefined}
              offset={fs.data.offset as number | null | undefined}
              recycleBin={(fs.data.recycle_bin as unknown as RecycleEntry[]) ?? []}
              sensitiveIndex={
                (fs.data.sensitive_index as Record<string, Record<string, number>> | undefined) ?? {}
              }
            />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
