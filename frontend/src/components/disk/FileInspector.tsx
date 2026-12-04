import { ArrowUpRight, Biohazard, Check, Download, Eye, FileText, Loader2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { problemMessage } from "@/api/client";
import { downloadFileByInode } from "@/api/files";
import { useScanFileForMalware } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/input";
import { FileContentViewer } from "@/components/disk/FileContentViewer";
import { FileMetadataViewer } from "@/components/disk/FileMetadataViewer";

/**
 * One consistent inline detail panel for any file we can inspect — a live file,
 * an unallocated (carved) file, or a Recycle Bin deletion. Renders a metadata
 * grid plus the same View-content / Full-metadata / Download actions, so every
 * "deleted" surface behaves identically (no jumping to the bottom of the page).
 */
export function FileInspector({
  evidenceId,
  offset,
  inode,
  fileName,
  fields,
  downloadLabel = "Download",
  canIstat = true,
  autoPreview = false,
  note,
}: {
  evidenceId?: string;
  offset?: number | null;
  /** Inode of the data to read (the $R content file for Recycle Bin entries). */
  inode?: string;
  fileName: string;
  fields: [string, ReactNode][];
  downloadLabel?: string;
  canIstat?: boolean;
  autoPreview?: boolean;
  note?: ReactNode;
}) {
  const hasContent = Boolean(evidenceId && inode);
  const [preview, setPreview] = useState(autoPreview && hasContent);
  const [meta, setMeta] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const malware = useScanFileForMalware();
  const [mwOpen, setMwOpen] = useState(false);
  const [repVt, setRepVt] = useState(true);
  const [repMb, setRepMb] = useState(true);
  const [repCapa, setRepCapa] = useState(false);

  const onDownload = async () => {
    if (!hasContent) return;
    setDownloading(true);
    try {
      await downloadFileByInode(evidenceId!, inode!, offset, fileName);
    } finally {
      setDownloading(false);
    }
  };

  const runMalware = () => {
    if (!hasContent) return;
    malware.mutate({
      evidence_id: evidenceId!,
      inode: inode!,
      offset,
      name: fileName,
      enable_reputation: repVt || repMb,
      use_virustotal: repVt,
      use_malwarebazaar: repMb,
      enable_capa: repCapa,
    });
  };

  return (
    <div className="space-y-3 rounded-md border bg-muted/20 p-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
        {fields.map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-all font-mono">{v}</dd>
          </div>
        ))}
      </dl>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        {hasContent ? (
          <>
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPreview((p) => !p)}>
              <Eye className="h-3.5 w-3.5" />
              {preview ? "Hide content" : "View content / hex"}
            </Button>
            {canIstat && (
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setMeta((m) => !m)}>
                <FileText className="h-3.5 w-3.5" />
                {meta ? "Hide full metadata" : "Full metadata (istat)"}
              </Button>
            )}
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onDownload} disabled={downloading}>
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {downloadLabel}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => setMwOpen((o) => !o)}
              disabled={malware.isSuccess}
              title="Statically analyze this file for malware (it is never executed)"
            >
              {malware.isSuccess ? (
                <Check className="h-3.5 w-3.5 text-severity-low" />
              ) : (
                <Biohazard className="h-3.5 w-3.5" />
              )}
              {malware.isSuccess ? "Sent to analysis" : "Send to Malware Analysis"}
            </Button>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            No recoverable content for this entry (its data record was not located).
          </span>
        )}
      </div>

      {mwOpen && !malware.isSuccess && hasContent && (
        <div className="space-y-2 rounded-md border border-border/60 bg-muted/30 p-3 text-xs">
          <div className="font-medium">
            Hash-reputation checks{" "}
            <span className="font-normal text-muted-foreground">
              — only the file's SHA-256 is sent, never the file
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            <Checkbox label="VirusTotal" checked={repVt} onChange={(e) => setRepVt(e.target.checked)} />
            <Checkbox label="MalwareBazaar" checked={repMb} onChange={(e) => setRepMb(e.target.checked)} />
            <Checkbox label="capa capabilities (slower)" checked={repCapa} onChange={(e) => setRepCapa(e.target.checked)} />
          </div>
          {(repVt || repMb) && (
            <p className="text-[11px] text-muted-foreground">
              VirusTotal & MalwareBazaar use API keys from{" "}
              <Link to="/settings" className="underline">
                Settings → Integrations
              </Link>{" "}
              (skipped if unset). Structural analysis + YARA always run.
            </p>
          )}
          <Button size="sm" className="h-8 text-xs" onClick={runMalware} disabled={malware.isPending}>
            {malware.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Biohazard className="h-3.5 w-3.5" />
            )}
            Run analysis
          </Button>
        </div>
      )}

      {malware.isSuccess && (
        <div className="flex items-center gap-2 rounded-md border border-severity-low/30 bg-severity-low/10 px-3 py-2 text-xs text-foreground">
          <Biohazard className="h-3.5 w-3.5 shrink-0 text-severity-low" />
          <span>
            Submitted for static malware analysis. Results will appear in the case report and on the{" "}
            <Link to="/malware" className="inline-flex items-center gap-0.5 font-medium text-primary underline">
              Malware page <ArrowUpRight className="h-3 w-3" />
            </Link>
            .
          </span>
        </div>
      )}
      {malware.isError && (
        <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {problemMessage(malware.error)}
        </p>
      )}

      {preview && hasContent && (
        <FileContentViewer evidenceId={evidenceId} inode={inode} offset={offset} fileName={fileName} />
      )}
      {meta && hasContent && (
        <FileMetadataViewer evidenceId={evidenceId} inode={inode} offset={offset} />
      )}
    </div>
  );
}
