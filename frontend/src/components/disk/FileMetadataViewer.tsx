import { Loader2 } from "lucide-react";
import { problemMessage } from "@/api/client";
import { useFileMetadata } from "@/api/hooks";

/**
 * Full TSK metadata (istat) for a file — MFT attributes, data runs, and every
 * timestamp set. This is the Autopsy "Metadata" view, fetched on demand.
 */
export function FileMetadataViewer({
  evidenceId,
  inode,
  offset,
}: {
  evidenceId?: string;
  inode?: string;
  offset?: number | null;
}) {
  const { data, isLoading, error } = useFileMetadata(evidenceId, inode, offset, true);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-1 py-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Reading istat metadata…
      </div>
    );
  }
  if (error) return <p className="px-1 py-3 text-xs text-destructive">{problemMessage(error)}</p>;
  return (
    <pre className="max-h-[28rem] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed">
      {data?.text || "(no metadata)"}
    </pre>
  );
}
