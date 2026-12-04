import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { problemMessage } from "@/api/client";
import { useCustody, useDeleteEvidence, useEvidence } from "@/api/hooks";
import {
  deriveImageMeta,
  looksSegmented,
  sortSegments,
  uploadEvidence,
  uploadEvidenceSegments,
  type UploadProgress,
} from "@/api/upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { cn, formatBytes } from "@/lib/utils";
import type { Evidence } from "@/types/api";

const TYPES = [
  { value: "disk_image", label: "Disk image (E01/RAW/DD/VMDK/VHD)" },
  { value: "memory", label: "Memory dump" },
  { value: "pcap", label: "Network capture (PCAP/PCAPNG)" },
  { value: "file", label: "Single file" },
];

function statusVariant(s: Evidence["status"]) {
  if (s === "ready") return "default";
  if (s === "error" || s === "quarantined") return "secondary";
  return "secondary";
}

function CustodyChain({ evidenceId }: { evidenceId: string }) {
  const { data } = useCustody(evidenceId);
  if (!data?.length) return null;
  return (
    <div className="mt-2 space-y-1 border-l-2 border-primary/40 pl-3">
      {data.map((c) => (
        <div key={c.id} className="text-xs">
          <span className="font-semibold capitalize">{c.action}</span>
          <span className="text-muted-foreground"> · {new Date(c.created_at).toLocaleString()}</span>
          <div className="font-mono text-[10px] text-muted-foreground">#{c.entry_hash.slice(0, 16)}…</div>
        </div>
      ))}
    </div>
  );
}

export function EvidencePanel({ caseId }: { caseId: string }) {
  const qc = useQueryClient();
  const { data: evidence } = useEvidence(caseId);
  const deleteEvidence = useDeleteEvidence(caseId);
  const [files, setFiles] = useState<File[]>([]);
  const [label, setLabel] = useState("");
  const [type, setType] = useState("disk_image");
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Evidence | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const totalSize = files.reduce((s, f) => s + f.size, 0);
  // Multiple files (or a clear segment set) ⇒ treat as one fragmented image.
  const segmented = files.length > 1;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length) setFiles(dropped);
  };

  const onUpload = async () => {
    if (!files.length) return;
    setError(null);
    setProgress({ fraction: 0, uploadedBytes: 0, totalBytes: totalSize, bytesPerSec: 0 });
    const meta = deriveImageMeta(files);
    const evidenceMeta = { label: label || meta.label, evidence_type: type, format: meta.format };
    try {
      if (meta.segmented) {
        await uploadEvidenceSegments(caseId, files, evidenceMeta, setProgress);
      } else {
        await uploadEvidence(caseId, files[0], evidenceMeta, setProgress);
      }
      setFiles([]);
      setLabel("");
      qc.invalidateQueries({ queryKey: ["evidence", caseId] });
    } catch (e) {
      setError(problemMessage(e));
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UploadCloud className="h-4 w-4 text-primary" /> Add evidence
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Drop zone — the primary affordance for the app's primary action. */}
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-all duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              dragging
                ? "border-primary/70 bg-primary/5 shadow-glow-sm"
                : "border-border/80 hover:border-primary/40 hover:bg-accent/30",
            )}
          >
            <span
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-xl transition-all",
                files.length ? "bg-brand text-white shadow-glow-sm" : "border border-border/60 bg-muted/40 text-muted-foreground",
              )}
            >
              <FileUp className="h-5 w-5" />
            </span>
            {files.length === 1 ? (
              <div className="text-sm">
                <span className="font-medium">{files[0].name}</span>
                <span className="text-muted-foreground"> · {formatBytes(files[0].size)}</span>
              </div>
            ) : files.length > 1 ? (
              <div className="text-sm">
                <span className="font-medium">{files.length} segments</span>
                <span className="text-muted-foreground"> · {formatBytes(totalSize)} total</span>
                <div className="mt-1 max-h-24 overflow-y-auto font-mono text-[11px] text-muted-foreground">
                  {sortSegments(files).map((f) => (
                    <div key={f.name}>{f.name}</div>
                  ))}
                </div>
                {!looksSegmented(files) && (
                  <p className="mt-1 text-[11px] text-amber-500">
                    These don't look like an ordered segment set (.E01/.E02 or .001/.002) — upload anyway?
                  </p>
                )}
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium">Drop an image here, or click to browse</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  E01, RAW/DD, VMDK, VHD, memory dumps, PCAP — hashed on arrival
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Select multiple files for a split/segmented image (.E01/.E02… or .001/.002…)
                </p>
              </div>
            )}
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            />
          </button>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              type="text"
              placeholder="Label (defaults to file name)"
              aria-label="Evidence label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <Select value={type} aria-label="Evidence type" onChange={(e) => setType(e.target.value)}>
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </div>

          {progress !== null && (
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="bg-brand h-full rounded-full transition-all"
                  style={{ width: `${progress.fraction * 100}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>
                  {formatBytes(progress.uploadedBytes)} / {formatBytes(progress.totalBytes)} (
                  {Math.round(progress.fraction * 100)}%)
                </span>
                <span>{progress.bytesPerSec > 0 ? `${formatBytes(progress.bytesPerSec)}/s` : "…"}</span>
              </div>
            </div>
          )}
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button onClick={onUpload} disabled={!files.length || progress !== null}>
            {progress !== null
              ? `Uploading ${Math.round(progress.fraction * 100)}%`
              : segmented
                ? `Upload ${files.length} segments & hash`
                : "Upload & hash"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <div className="divide-y divide-border/50">
          {evidence?.length === 0 && (
            <EmptyState
              icon={UploadCloud}
              title="No evidence uploaded yet"
              hint="Drop a disk image, memory dump, or packet capture above to begin the investigation."
            />
          )}
          {evidence?.map((e) => (
            <div key={e.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  className="flex flex-1 items-center justify-between rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  aria-expanded={expanded === e.id}
                  onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                >
                  <div>
                    <div className="font-medium">{e.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {e.evidence_type} · {e.format} · {formatBytes(e.size_bytes)}
                    </div>
                  </div>
                  <Badge variant={statusVariant(e.status)} className="capitalize">
                    {e.status === "ready" && <CheckCircle2 className="mr-1 h-3 w-3" />}
                    {e.status}
                  </Badge>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete evidence"
                  onClick={() => setPendingDelete(e)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
              {expanded === e.id && (
                <div className="mt-3 space-y-1 text-xs">
                  {e.sha256 ? (
                    <>
                      <div className="font-mono">MD5: {e.md5}</div>
                      <div className="font-mono">SHA1: {e.sha1}</div>
                      <div className="font-mono">SHA256: {e.sha256}</div>
                    </>
                  ) : (
                    <div className="text-muted-foreground">Hashes pending verification…</div>
                  )}
                  <div className="flex items-center gap-1 pt-2 font-medium text-muted-foreground">
                    <ShieldCheck className="h-3 w-3" /> Chain of custody
                  </div>
                  <CustodyChain evidenceId={e.id} />
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete evidence "${pendingDelete?.label}"?`}
        description="This permanently removes the evidence file along with its analysis jobs and findings."
        isPending={deleteEvidence.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) deleteEvidence.mutate(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
