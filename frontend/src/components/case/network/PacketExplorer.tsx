import { Bookmark, Download, Loader2, Play, Repeat, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import { useFollowStream, useNetPackets, type FollowResult, type PacketRow } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn, formatBytes } from "@/lib/utils";
import { PacketDetail } from "@/components/case/network/PacketDetail";
import { dstOf, protoTone, srcOf } from "@/components/case/network/util";

// Wireshark-style preset display filters.
const QUICK = [
  "http", "dns", "tls", "tcp", "udp", "icmp", "arp",
  "tcp.flags.syn==1 && tcp.flags.ack==0", "tcp.analysis.retransmission",
  "http.request", "http.response.code >= 400", "_ws.expert",
];
const RENDER_CAP = 5000;
const TAGS_KEY = "cf-net-filters";

function FollowView({ f, onClose }: { f: FollowResult; onClose: () => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/40 px-3 py-2 text-sm">
        <Repeat className="h-4 w-4 text-primary" />
        <span className="font-medium">Follow {f.proto.toUpperCase()} stream {f.stream}</span>
        <span className="text-xs text-muted-foreground">
          <span className="text-sky-600 dark:text-sky-400">{f.node0}</span> ↔{" "}
          <span className="text-rose-600 dark:text-rose-400">{f.node1}</span>
          {" · "}
          {formatBytes(f.client_bytes)} → / ← {formatBytes(f.server_bytes)}
        </span>
        <button onClick={onClose} className="ml-auto text-xs text-primary underline">close</button>
      </div>
      <div className="max-h-[26rem] overflow-auto bg-background p-2 font-mono text-[11px] leading-relaxed">
        {f.chunks.map((c, i) => (
          <pre
            key={i}
            className={cn(
              "whitespace-pre-wrap break-all",
              c.dir === "c2s" ? "text-sky-700 dark:text-sky-400" : "text-rose-700 dark:text-rose-400",
            )}
          >
            {c.text}
          </pre>
        ))}
        {f.chunks.length === 0 && <span className="text-muted-foreground">No reassembled payload.</span>}
      </div>
    </Card>
  );
}

export function PacketExplorer({ evidenceId }: { evidenceId?: string }) {
  const [filterInput, setFilterInput] = useState("");
  const [applied, setApplied] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [colInput, setColInput] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [follow, setFollow] = useState<FollowResult | null>(null);
  const [tags, setTags] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(TAGS_KEY) || "[]");
    } catch {
      return [];
    }
  });

  const pkts = useNetPackets(evidenceId);
  const flw = useFollowStream(evidenceId);

  const run = (filter: string, cols: string[]) => {
    setSelected(null);
    setFollow(null);
    pkts.mutate({ filter, columns: cols, limit: 10000 });
  };
  // Initial load.
  useEffect(() => {
    if (evidenceId) run("", []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evidenceId]);

  const apply = (f: string) => {
    setFilterInput(f);
    setApplied(f);
    run(f, columns);
  };
  const addColumn = (field: string) => {
    if (columns.includes(field)) return;
    const next = [...columns, field];
    setColumns(next);
    run(applied, next);
  };
  const removeColumn = (field: string) => {
    const next = columns.filter((c) => c !== field);
    setColumns(next);
    run(applied, next);
  };
  const saveTag = () => {
    const f = filterInput.trim();
    if (!f || tags.includes(f)) return;
    const next = [...tags, f];
    setTags(next);
    localStorage.setItem(TAGS_KEY, JSON.stringify(next));
  };
  const removeTag = (t: string) => {
    const next = tags.filter((x) => x !== t);
    setTags(next);
    localStorage.setItem(TAGS_KEY, JSON.stringify(next));
  };

  const rows = useMemo(() => pkts.data?.rows ?? [], [pkts.data]);
  const selectedRow = useMemo(
    () => rows.find((r) => Number(r["frame.number"]) === selected),
    [rows, selected],
  );

  const followStream = (proto: "tcp" | "udp", stream: number) => {
    setSelected(null); // close the packet-detail modal so the stream view is unobstructed
    flw.mutate({ proto, stream });
  };
  const followSelected = () => {
    if (!selectedRow) return;
    if (selectedRow["tcp.stream"]) followStream("tcp", Number(selectedRow["tcp.stream"]));
    else if (selectedRow["udp.stream"]) followStream("udp", Number(selectedRow["udp.stream"]));
  };
  useEffect(() => {
    if (flw.data) setFollow(flw.data);
  }, [flw.data]);

  const exportCsv = () => {
    const cols = ["No.", "Time", "Source", "Destination", "Protocol", "Length", "Info", ...columns];
    const cell = (r: PacketRow, c: string) => {
      if (c === "No.") return r["frame.number"];
      if (c === "Time") return r["frame.time_relative"];
      if (c === "Source") return srcOf(r);
      if (c === "Destination") return dstOf(r);
      if (c === "Protocol") return r["_ws.col.Protocol"];
      if (c === "Length") return r["frame.len"];
      if (c === "Info") return r["_ws.col.Info"];
      return r[c] ?? "";
    };
    const esc = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(cell(r, c))).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "packets.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const followable = selectedRow && (selectedRow["tcp.stream"] || selectedRow["udp.stream"]);

  const tableColumns: DataColumn<PacketRow>[] = [
    { key: "no", header: "No.", align: "right", render: (r) => <span className="text-muted-foreground">{r["frame.number"]}</span> },
    { key: "time", header: "Time", align: "right", render: (r) => <span className="text-muted-foreground">{Number(r["frame.time_relative"]).toFixed(3)}</span> },
    { key: "src", header: "Source", render: (r) => srcOf(r) || "—" },
    { key: "dst", header: "Destination", render: (r) => dstOf(r) || "—" },
    {
      key: "proto",
      header: "Protocol",
      render: (r) => (
        <span className={cn("font-semibold", protoTone(r["_ws.col.Protocol"]))}>
          {r["_ws.col.Protocol"] || "—"}
        </span>
      ),
    },
    { key: "len", header: "Length", align: "right", render: (r) => r["frame.len"] },
    {
      key: "info",
      header: "Info",
      className: "max-w-[36rem] truncate",
      render: (r) => <span title={r["_ws.col.Info"]}>{r["_ws.col.Info"]}</span>,
    },
    ...columns.map((c) => ({
      key: c,
      header: c,
      render: (r: PacketRow) => r[c] || "—",
    })),
  ];

  return (
    <div className="space-y-2">
      {/* Display filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          fieldSize="sm"
          value={filterInput}
          onChange={(e) => setFilterInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply(filterInput.trim())}
          placeholder='Display filter — e.g.  ip.addr == 1.2.3.4 && http.request'
          aria-label="Display filter"
          className={cn(
            "flex-1 font-mono",
            pkts.isError ? "border-destructive" : applied ? "border-severity-low/60" : undefined,
          )}
        />
        <Button size="sm" onClick={() => apply(filterInput.trim())} disabled={!evidenceId || pkts.isPending}>
          {pkts.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          Apply
        </Button>
        {applied && (
          <Button size="sm" variant="outline" onClick={() => apply("")}>
            Clear
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={saveTag} title="Save this filter as a tag">
          <Bookmark className="h-3.5 w-3.5" /> Save
        </Button>
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={!rows.length}>
          <Download className="h-3.5 w-3.5" /> CSV
        </Button>
      </div>

      {/* Quick filters + saved tags */}
      <div className="flex flex-wrap items-center gap-1.5">
        {QUICK.map((q) => (
          <button
            key={q}
            onClick={() => apply(q)}
            className="rounded-md border border-border/70 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {q}
          </button>
        ))}
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-1 rounded-md border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[11px]">
            <button onClick={() => apply(t)} className="text-primary">{t}</button>
            <button onClick={() => removeTag(t)} aria-label={`Remove saved filter ${t}`} className="text-muted-foreground hover:text-foreground">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>

      {/* Custom columns */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Columns:</span>
        {columns.map((c) => (
          <span key={c} className="flex items-center gap-1 rounded-md border border-border/70 px-2 py-0.5 font-mono">
            {c}
            <button onClick={() => removeColumn(c)} aria-label={`Remove column ${c}`} className="text-muted-foreground hover:text-foreground">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <Input
          fieldSize="sm"
          value={colInput}
          onChange={(e) => setColInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && colInput.trim()) {
              addColumn(colInput.trim());
              setColInput("");
            }
          }}
          placeholder="add field e.g. tcp.port"
          aria-label="Add packet field as column"
          className="h-7 w-40 font-mono text-[11px]"
        />
      </div>

      {pkts.isError && <p className="text-xs text-destructive">{problemMessage(pkts.error)}</p>}

      {/* Packet list */}
      <DataTable
        columns={tableColumns}
        rows={rows.slice(0, RENDER_CAP)}
        rowKey={(r) => r["frame.number"]}
        onRowClick={(r) => {
          const no = Number(r["frame.number"]);
          setSelected(no === selected ? null : no);
        }}
        isRowActive={(r) => Number(r["frame.number"]) === selected}
        rowClassName={() => "font-mono"}
        dense
        maxHeight="max-h-[32rem]"
        loading={pkts.isPending && !pkts.data}
        emptyMessage="No packets match the filter."
        footer={
          <>
            <span>
              {(pkts.data?.total ?? 0).toLocaleString()} packets{applied ? " (filtered)" : ""}
              {rows.length > RENDER_CAP ? ` · showing first ${RENDER_CAP.toLocaleString()}` : ""}
              {pkts.data?.truncated ? " · capped at 10k" : ""}
            </span>
            {followable && (
              <button onClick={followSelected} className="ml-auto flex items-center gap-1 text-primary underline">
                {flw.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Repeat className="h-3 w-3" />}
                Follow {selectedRow!["tcp.stream"] ? "TCP" : "UDP"} stream
              </button>
            )}
          </>
        }
      />

      <Modal
        open={Boolean(follow)}
        onClose={() => setFollow(null)}
        title={follow ? `Follow ${follow.proto.toUpperCase()} stream ${follow.stream}` : ""}
        size="xl"
      >
        {follow && <FollowView f={follow} onClose={() => setFollow(null)} />}
      </Modal>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected !== null ? `Packet #${selected}` : ""}
        size="xl"
      >
        {selected !== null && (
          <PacketDetail
            evidenceId={evidenceId}
            number={selected}
            onApplyFilter={(clause) => apply(applied ? `${applied} && ${clause}` : clause)}
            onAddColumn={addColumn}
            onFollow={followStream}
          />
        )}
      </Modal>
    </div>
  );
}
