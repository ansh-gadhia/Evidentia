import {
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  FolderOpen,
  FolderTree,
  HardDrive,
  Loader2,
  Recycle,
  Search,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import { useDiskSearch } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { DataTable, MonoCell } from "@/components/ui/data-table";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { FileInspector } from "@/components/disk/FileInspector";
import { cn, fmtTimestamp, formatBytes } from "@/lib/utils";
import { sensitiveSummary } from "@/lib/sensitive";
import type { FileEntry } from "@/types/api";

type SearchMode = "filename" | "content" | "regex";

/**
 * Autopsy-surpassing file browser.
 *  - Flat, fixed-height, ALWAYS-scrollable table that shows every file by default
 *    (no navigation required to see files).
 *  - Instant search, sortable columns, deleted files badged.
 *  - Optional folder tree that filters the table to a subtree.
 */

// Very large filesystems can hold tens of thousands of entries; rendering them
// all stalls the tab. The footer states the cap whenever it kicks in.
const RENDER_CAP = 2000;

interface DirNode {
  name: string;
  path: string;
  children: Map<string, DirNode>;
}
type SortKey = "path" | "size" | "mtime";

function parentPath(p: string): string {
  const t = p.replace(/\/+$/, "");
  const i = t.lastIndexOf("/");
  return i <= 0 ? "/" : t.slice(0, i);
}
function inDir(path: string, dir: string): boolean {
  return dir === "/" ? true : path === dir || path.startsWith(dir + "/");
}

function buildTree(files: FileEntry[]): DirNode {
  const root: DirNode = { name: "/", path: "/", children: new Map() };
  const ensure = (path: string) => {
    if (!path || path === "/") return;
    let node = root;
    let acc = "";
    for (const seg of path.split("/").filter(Boolean)) {
      acc += "/" + seg;
      if (!node.children.has(acc)) node.children.set(acc, { name: seg, path: acc, children: new Map() });
      node = node.children.get(acc)!;
    }
  };
  for (const f of files) ensure(f.type === "dir" ? f.path : parentPath(f.path));
  return root;
}

function TreeRow({
  node,
  depth,
  selected,
  onSelect,
}: {
  node: DirNode;
  depth: number;
  selected: string;
  onSelect: (p: string) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const kids = [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div>
      <button
        onClick={() => {
          onSelect(node.path);
          if (kids.length) setOpen((o) => !o);
        }}
        className={cn(
          "flex w-full items-center gap-1 rounded px-1 py-1 text-left text-xs transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
          selected === node.path && "bg-primary/10 text-primary",
        )}
        style={{ paddingLeft: `${depth * 10 + 4}px` }}
      >
        {kids.length ? (
          open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />
        ) : (
          <span className="w-3 shrink-0" />
        )}
        {open && kids.length ? (
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-severity-medium" />
        ) : (
          <Folder className="h-3.5 w-3.5 shrink-0 text-severity-medium" />
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {open && kids.map((k) => (
        <TreeRow key={k.path} node={k} depth={depth + 1} selected={selected} onSelect={onSelect} />
      ))}
    </div>
  );
}

export interface RecycleEntry {
  original_path: string;
  original_name: string;
  size: number;
  deleted_at: string | null;
  meta_path: string;
  content_path: string | null;
  content_inode: string | null;
}

interface InspectTarget {
  title: string;
  inode?: string;
  fileName: string;
  fields: [string, React.ReactNode][];
  downloadLabel?: string;
  autoPreview?: boolean;
  canIstat?: boolean;
  note?: React.ReactNode;
}

export function DiskBrowser({
  files,
  filesystem,
  diagnostics,
  evidenceId,
  offset,
  recycleBin = [],
  sensitiveIndex = {},
}: {
  files: FileEntry[];
  filesystem?: Record<string, unknown>;
  diagnostics?: Record<string, unknown>;
  evidenceId?: string;
  offset?: number | null;
  recycleBin?: RecycleEntry[];
  // inode → {kind: count} for files that contain PII/secrets (badges rows).
  sensitiveIndex?: Record<string, Record<string, number>>;
}) {
  const [showSystem, setShowSystem] = useState(true);
  const [deletedOnly, setDeletedOnly] = useState(false);
  const [sensitiveOnly, setSensitiveOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode>("filename");
  const [showTree, setShowTree] = useState(false);
  const [selectedDir, setSelectedDir] = useState("/");
  // The file/entry currently inspected in the popup layer (null = closed).
  const [inspect, setInspect] = useState<InspectTarget | null>(null);

  const search = useDiskSearch(evidenceId);
  const byInode = useMemo(() => {
    const m = new Map<string, FileEntry>();
    for (const f of files) m.set(f.inode, f);
    return m;
  }, [files]);

  const deletedFiles = useMemo(() => files.filter((f) => f.deleted), [files]);

  // Filename = instant client-side filter; content/regex = server-side scan of bytes.
  const runSearch = () => {
    const q = query.trim();
    if (!q || searchMode === "filename" || !evidenceId) return;
    search.mutate({
      query: q,
      mode: searchMode === "regex" ? "regex" : "literal",
      scope: "content",
      offset,
    });
  };

  const [sortKey, setSortKey] = useState<SortKey>("path");
  const [sortAsc, setSortAsc] = useState(true);
  const toggleSort = (key: SortKey) =>
    sortKey === key ? setSortAsc((a) => !a) : (setSortKey(key), setSortAsc(true));

  // Open the popup inspector for a filesystem entry.
  const selectFile = (f: FileEntry) =>
    setInspect({
      title: f.path,
      inode: f.inode,
      fileName: f.name,
      autoPreview: f.type === "file",
      canIstat: f.type === "file",
      fields: [
        ["Inode", f.inode],
        ["Size", formatBytes(f.size)],
        ["Type", f.type],
        ["Mode", f.mode ?? "—"],
        ["UID", f.uid ?? "—"],
        ["GID", f.gid ?? "—"],
        ["Deleted", String(f.deleted)],
        ["System", String(f.system)],
        ["Modified (M)", f.mtime ?? "—"],
        ["Accessed (A)", f.atime ?? "—"],
        ["Changed (C)", f.ctime ?? "—"],
        ["Created (B)", f.crtime ?? "—"],
      ],
    });

  // Open the popup inspector for a Recycle Bin deletion ($R content).
  const inspectRecycle = (e: RecycleEntry) =>
    setInspect({
      title: e.original_name,
      inode: e.content_inode ?? undefined,
      fileName: e.original_name,
      downloadLabel: "Recover",
      autoPreview: true,
      fields: [
        ["Original name", e.original_name],
        ["Original path", e.original_path],
        ["Size", formatBytes(e.size)],
        ["Deleted", fmtTimestamp(e.deleted_at)],
        ["$I metadata", e.meta_path],
        ["$R content", e.content_path ?? "not located"],
        ["Content inode", e.content_inode ?? "—"],
      ],
      note: !e.content_inode
        ? "The $R content file wasn't located — only the $I metadata above is available."
        : undefined,
    });

  const hasSensitive = (f: FileEntry) => Boolean(sensitiveIndex[f.inode]);
  const sensitiveCount = useMemo(
    () => files.filter(hasSensitive).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [files, sensitiveIndex],
  );

  const counts = useMemo(
    () => ({
      total: files.length,
      deleted: files.filter((f) => f.deleted).length,
      user: files.filter((f) => !f.system).length,
    }),
    [files],
  );

  const tree = useMemo(() => buildTree(files.filter((f) => showSystem || !f.system)), [files, showSystem]);

  const rows = useMemo(() => {
    const q = query.toLowerCase();
    const out = files
      // Deleted files are always shown — they're the point — even if flagged system.
      .filter((f) => showSystem || !f.system || f.deleted)
      .filter((f) => !deletedOnly || f.deleted)
      .filter((f) => !sensitiveOnly || hasSensitive(f))
      .filter((f) => inDir(f.path, selectedDir))
      // Live path filter only in "filename" mode (content/regex use the server search).
      .filter((f) => searchMode !== "filename" || !q || f.path.toLowerCase().includes(q));
    out.sort((a, b) => {
      let c = 0;
      if (sortKey === "size") c = a.size - b.size;
      else if (sortKey === "mtime") c = (a.mtime ?? "").localeCompare(b.mtime ?? "");
      else c = a.path.localeCompare(b.path);
      return sortAsc ? c : -c;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, showSystem, deletedOnly, sensitiveOnly, sensitiveIndex, selectedDir, query, searchMode, sortKey, sortAsc]);

  const sensitiveBadge = (f: FileEntry) =>
    hasSensitive(f) && (
      <span
        className="rounded border border-severity-high/30 bg-severity-high/15 px-1.5 py-0.5 text-[10px] font-semibold text-severity-high"
        title={sensitiveSummary(sensitiveIndex[f.inode])}
      >
        sensitive
      </span>
    );

  return (
    <div className="space-y-2">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="flex items-center gap-1 font-medium">
          <HardDrive className="h-4 w-4 text-primary" />
          {String(filesystem?.["File System Type"] ?? "Filesystem")}
        </span>
        <span className="flex items-center gap-2 text-muted-foreground">
          <span title="Every file & directory entry on the filesystem">{counts.total} items</span>
          <span title="Real user/application files (excludes OS & filesystem metadata like $MFT)">
            · {counts.user} user
          </span>
          <span title="Filesystem metadata: $MFT, $Boot, $Extend, FAT tables, etc.">
            · {counts.total - counts.user} system
          </span>
          <span title="Files whose filesystem record is UNALLOCATED — emptied from the Recycle Bin or Shift+Deleted, recoverable only by carving. (Recycle Bin deletions stay allocated and are listed separately below.)">
            · {counts.deleted} unallocated
          </span>
          {recycleBin.length > 0 && (
            <span title="Files sent to the Windows Recycle Bin (still allocated, recovered from $I/$R metadata).">
              · {recycleBin.length} recycle-bin
            </span>
          )}
          {sensitiveCount > 0 && (
            <span
              className="font-semibold text-severity-high"
              title="Files containing detected PII / secrets (Aadhaar, cards, keys, emails…)."
            >
              · {sensitiveCount} with sensitive data
            </span>
          )}
        </span>
        <div className="flex items-center gap-1">
          <Select
            fieldSize="sm"
            value={searchMode}
            onChange={(e) => setSearchMode(e.target.value as SearchMode)}
            aria-label="Search mode"
            className="h-7 w-28"
            title="Filename = match paths · Content = keyword inside files · Regex = pattern inside files"
          >
            <option value="filename">Filename</option>
            <option value="content">Content</option>
            <option value="regex">Regex</option>
          </Select>
          <Input
            fieldSize="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runSearch()}
            aria-label="Search files"
            placeholder={
              searchMode === "filename"
                ? "Filter by path…"
                : searchMode === "regex"
                  ? "Regex in file contents…"
                  : "Keyword in file contents…"
            }
            className="h-7 w-56"
          />
          {searchMode !== "filename" && (
            <Button
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={runSearch}
              disabled={!query.trim() || !evidenceId || search.isPending}
              title={evidenceId ? "Search file contents" : "Content search unavailable"}
            >
              {search.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              Search
            </Button>
          )}
        </div>
        <Checkbox
          label="System files"
          checked={showSystem}
          onChange={(e) => setShowSystem(e.target.checked)}
        />
        <Checkbox
          label="Unallocated only"
          title="Show only unallocated (carved) entries"
          checked={deletedOnly}
          onChange={(e) => setDeletedOnly(e.target.checked)}
        />
        {sensitiveCount > 0 && (
          <Checkbox
            label="Sensitive only"
            className="text-severity-high hover:text-severity-high"
            title="Show only files with detected PII/secrets"
            checked={sensitiveOnly}
            onChange={(e) => setSensitiveOnly(e.target.checked)}
          />
        )}
        <button
          onClick={() => setShowTree((t) => !t)}
          aria-pressed={showTree}
          className={cn(
            "flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            showTree && "bg-accent",
          )}
        >
          <FolderTree className="h-3.5 w-3.5" /> Folders
        </button>
        {selectedDir !== "/" && (
          <button onClick={() => setSelectedDir("/")} className="text-primary underline">
            clear folder ({selectedDir})
          </button>
        )}
      </div>

      {/* Content / regex search results (icat-scanned on the server). */}
      {searchMode !== "filename" && (search.isPending || search.data || search.isError) && (
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-border/60 bg-muted/40 px-3 py-2 text-sm font-medium">
            <Search className="h-4 w-4 text-primary" />
            {searchMode === "regex" ? "Regex" : "Content"} search
            {search.data && (
              <span className="text-xs font-normal text-muted-foreground">
                — {search.data.results.length} file{search.data.results.length === 1 ? "" : "s"} matched
                {" "}({search.data.scanned} scanned){search.data.truncated ? ", truncated" : ""}
              </span>
            )}
            <button
              onClick={() => search.reset()}
              className="ml-auto text-xs text-primary underline"
            >
              clear
            </button>
          </div>
          {search.isPending && (
            <p className="flex items-center gap-2 px-3 py-6 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Scanning file contents on the image…
            </p>
          )}
          {search.isError && (
            <p className="px-3 py-4 text-xs text-destructive">{problemMessage(search.error)}</p>
          )}
          {search.data && !search.isPending && (
            <DataTable
              className="rounded-none border-0 shadow-none"
              maxHeight="max-h-[24rem]"
              columns={[
                {
                  key: "path",
                  header: "Path",
                  render: (r) => (
                    <span className="flex items-center gap-2">
                      {r.deleted ? (
                        <Trash2 className="h-3.5 w-3.5 shrink-0 text-severity-high" />
                      ) : (
                        <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className={cn("break-all", r.deleted && "text-severity-high")}>{r.path}</span>
                    </span>
                  ),
                },
                { key: "hits", header: "Hits", align: "right", render: (r) => <MonoCell>{r.count ?? "—"}</MonoCell> },
                {
                  key: "snippet",
                  header: "Snippet",
                  className: "break-all",
                  render: (r) => (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {r.snippet ? `…${r.snippet}…` : "—"}
                    </span>
                  ),
                },
              ]}
              rows={search.data.results}
              rowKey={(r) => r.path + r.inode}
              onRowClick={(r) => {
                const f = byInode.get(r.inode);
                if (f) selectFile(f);
              }}
              emptyMessage="No files matched."
            />
          )}
        </Card>
      )}

      {counts.total === 0 && (
        <Card className="space-y-2 p-4 text-sm">
          <p className="text-muted-foreground">
            This filesystem has <strong>0 files</strong>. The Sleuth Kit returned nothing for this
            image.
          </p>
          {Boolean(
            diagnostics?.["fls_stderr"] || diagnostics?.["mmls_stderr"] || diagnostics?.["hint"],
          ) && (
            <div className="rounded-md border border-severity-medium/40 bg-severity-medium/5 p-3 font-mono text-xs">
              {Boolean(diagnostics?.["hint"]) && (
                <p className="mb-2 font-sans text-severity-medium">{String(diagnostics?.["hint"])}</p>
              )}
              {Boolean(diagnostics?.["ewfexport_stderr"]) && (
                <p className="break-all">ewfexport: {String(diagnostics?.["ewfexport_stderr"])}</p>
              )}
              {Boolean(diagnostics?.["mmls_stderr"]) && (
                <p className="break-all">mmls: {String(diagnostics?.["mmls_stderr"])}</p>
              )}
              {Boolean(diagnostics?.["fls_stderr"]) && (
                <p className="break-all">fls: {String(diagnostics?.["fls_stderr"])}</p>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            If you just rebuilt the worker, re-run the disk job so this finding is regenerated by the
            new analyzer.
          </p>
        </Card>
      )}

      {recycleBin.length > 0 && (
        <CollapsibleCard
          icon={Recycle}
          tone="danger"
          title={`Recycle Bin — ${recycleBin.length} recovered deletion${recycleBin.length === 1 ? "" : "s"}`}
        >
          <DataTable
            className="rounded-none border-0 shadow-none"
            maxHeight="max-h-[28rem]"
            columns={[
              {
                key: "name",
                header: "Original name",
                render: (e) => <span className="font-medium text-severity-high">{e.original_name}</span>,
              },
              {
                key: "path",
                header: "Original path",
                className: "break-all",
                render: (e) => <MonoCell muted>{e.original_path}</MonoCell>,
              },
              { key: "size", header: "Size", align: "right", render: (e) => <MonoCell>{formatBytes(e.size)}</MonoCell> },
              { key: "deleted", header: "Deleted", render: (e) => <MonoCell muted>{fmtTimestamp(e.deleted_at)}</MonoCell> },
            ]}
            rows={recycleBin}
            rowKey={(e) => e.meta_path}
            onRowClick={inspectRecycle}
          />
        </CollapsibleCard>
      )}

      {deletedFiles.length > 0 && (
        <CollapsibleCard
          icon={Trash2}
          tone="danger"
          title={`Unallocated (deleted) files — ${deletedFiles.length} recovered`}
        >
          <DataTable
            className="rounded-none border-0 shadow-none"
            maxHeight="max-h-[28rem]"
            columns={[
              {
                key: "path",
                header: "Path",
                render: (f) => (
                  <span className="flex items-center gap-2">
                    <Trash2 className="h-4 w-4 shrink-0 text-severity-high" />
                    <span className="break-all text-severity-high">{f.path}</span>
                    {sensitiveBadge(f)}
                  </span>
                ),
              },
              {
                key: "size",
                header: "Size",
                align: "right",
                render: (f) => <MonoCell>{f.type === "dir" ? "—" : formatBytes(f.size)}</MonoCell>,
              },
              { key: "mtime", header: "Modified", render: (f) => <MonoCell muted>{fmtTimestamp(f.mtime)}</MonoCell> },
            ]}
            rows={deletedFiles.slice(0, 1000)}
            rowKey={(f) => f.path + f.inode}
            onRowClick={selectFile}
            footer={<span>Click a row to open its metadata, content/hex, and download in a popup.</span>}
          />
        </CollapsibleCard>
      )}

      {counts.total > 0 && (
        <div className="flex items-start gap-2">
          {showTree && (
            <Card className="max-h-[30rem] w-64 shrink-0 self-start overflow-auto p-1">
              <TreeRow node={tree} depth={0} selected={selectedDir} onSelect={setSelectedDir} />
            </Card>
          )}
          {/* Adaptive-height, scroll-past-30rem flat table */}
          <DataTable
            className="flex-1"
            maxHeight="max-h-[30rem]"
            columns={[
              {
                key: "path",
                header: "Path",
                onSort: () => toggleSort("path"),
                sorted: sortKey === "path" ? (sortAsc ? "asc" : "desc") : undefined,
                render: (f) => (
                  <span className="flex items-center gap-2">
                    {f.type === "dir" ? (
                      <Folder className="h-4 w-4 shrink-0 text-severity-medium" />
                    ) : f.deleted ? (
                      <Trash2 className="h-4 w-4 shrink-0 text-severity-high" />
                    ) : (
                      <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className={cn("break-all", f.deleted && "text-severity-high")}>{f.path}</span>
                  </span>
                ),
              },
              {
                key: "size",
                header: "Size",
                align: "right",
                onSort: () => toggleSort("size"),
                sorted: sortKey === "size" ? (sortAsc ? "asc" : "desc") : undefined,
                render: (f) => <MonoCell>{f.type === "dir" ? "—" : formatBytes(f.size)}</MonoCell>,
              },
              {
                key: "mtime",
                header: "Modified",
                onSort: () => toggleSort("mtime"),
                sorted: sortKey === "mtime" ? (sortAsc ? "asc" : "desc") : undefined,
                render: (f) => <MonoCell muted>{fmtTimestamp(f.mtime)}</MonoCell>,
              },
              {
                key: "flags",
                header: "Flags",
                className: "whitespace-nowrap",
                render: (f) => (
                  <span className="flex items-center gap-1 text-xs">
                    {f.deleted && (
                      <span className="font-semibold text-severity-high" title="Unallocated filesystem record (carved)">
                        unallocated
                      </span>
                    )}
                    {sensitiveBadge(f)}
                    {f.system && <span className="text-muted-foreground">system</span>}
                  </span>
                ),
              },
            ]}
            rows={rows.slice(0, RENDER_CAP)}
            rowKey={(f) => f.path + f.inode}
            onRowClick={selectFile}
            emptyMessage={counts.total === 0 ? "No file data." : "No files match the current filters."}
            footer={
              <span>
                Showing {Math.min(rows.length, RENDER_CAP)} of {counts.total} files
                {selectedDir !== "/" ? ` in ${selectedDir}` : ""}
                {rows.length > RENDER_CAP ? ` · first ${RENDER_CAP.toLocaleString()} rendered — refine the filter to narrow down` : ""}
              </span>
            }
          />
        </div>
      )}

      <Modal open={Boolean(inspect)} onClose={() => setInspect(null)} title={inspect?.title} size="xl">
        {inspect && (
          <FileInspector
            evidenceId={evidenceId}
            inode={inspect.inode}
            offset={offset}
            fileName={inspect.fileName}
            fields={inspect.fields}
            downloadLabel={inspect.downloadLabel}
            autoPreview={inspect.autoPreview}
            canIstat={inspect.canIstat}
            note={inspect.note}
          />
        )}
      </Modal>
    </div>
  );
}
