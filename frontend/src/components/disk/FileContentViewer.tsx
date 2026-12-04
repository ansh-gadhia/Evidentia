import { Binary, Download, FileText, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useFileContent } from "@/api/hooks";
import { problemMessage } from "@/api/client";
import { b64ToBytes, downloadFileByInode } from "@/api/files";
import { cn, formatBytes } from "@/lib/utils";

function hexDump(bytes: Uint8Array, max = 4096): string {
  const n = Math.min(bytes.length, max);
  const lines: string[] = [];
  for (let off = 0; off < n; off += 16) {
    const slice = bytes.subarray(off, Math.min(off + 16, n));
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
    const ascii = Array.from(slice, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "."))
      .join("");
    lines.push(`${off.toString(16).padStart(8, "0")}  ${hex.padEnd(47, " ")}  |${ascii}|`);
  }
  return lines.join("\n");
}

export function FileContentViewer({
  evidenceId,
  inode,
  offset,
  fileName,
}: {
  evidenceId?: string;
  inode?: string;
  offset?: number | null;
  fileName: string;
}) {
  const [view, setView] = useState<"text" | "hex">("text");
  const [downloading, setDownloading] = useState(false);
  const { data, isLoading, error } = useFileContent(evidenceId, inode, offset, true, fileName);

  const onDownload = async () => {
    if (!evidenceId || !inode) return;
    setDownloading(true);
    try {
      await downloadFileByInode(evidenceId, inode, offset, fileName);
    } finally {
      setDownloading(false);
    }
  };

  const bytes = useMemo(() => (data ? b64ToBytes(data.content_b64) : null), [data]);
  const text = useMemo(() => {
    if (!bytes) return "";
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 200_000));
  }, [bytes]);
  const hex = useMemo(() => (bytes ? hexDump(bytes) : ""), [bytes]);

  if (!evidenceId || !inode) {
    return (
      <p className="px-1 py-4 text-xs text-muted-foreground">
        Content preview is unavailable for this entry (no inode).
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs">
        <button
          onClick={() => setView("text")}
          aria-pressed={view === "text"}
          className={cn(
            "flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            view === "text" && "border-primary/40 bg-primary/10 text-primary",
          )}
        >
          <FileText className="h-3.5 w-3.5" /> Text
        </button>
        <button
          onClick={() => setView("hex")}
          aria-pressed={view === "hex"}
          className={cn(
            "flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            view === "hex" && "border-primary/40 bg-primary/10 text-primary",
          )}
        >
          <Binary className="h-3.5 w-3.5" /> Hex
        </button>
        {data && (
          <span className="text-muted-foreground">
            {formatBytes(data.size)} shown{data.truncated ? " (truncated to 1 MiB)" : ""}
          </span>
        )}
        <button
          onClick={onDownload}
          disabled={downloading}
          className="ml-auto flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
        >
          {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Download
        </button>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 px-1 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Extracting {fileName} from the image…
        </div>
      )}
      {error && (
        <p className="px-1 py-4 text-xs text-destructive">{problemMessage(error)}</p>
      )}
      {data && !isLoading && (
        <pre className="max-h-[28rem] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed">
          {view === "hex" ? hex : text || "(empty / non-text file — switch to Hex)"}
        </pre>
      )}
    </div>
  );
}
