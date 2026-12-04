import { ChevronDown, ChevronRight, Columns3, Filter, Loader2, Repeat } from "lucide-react";
import { useState } from "react";
import { usePacketDetail } from "@/api/hooks";
import { problemMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { filterClause } from "@/components/case/network/util";

// Friendly top-level protocol labels for the dissection tree.
const LAYER_LABEL: Record<string, string> = {
  frame: "Frame", eth: "Ethernet", sll: "Linux cooked", ip: "Internet Protocol v4",
  ipv6: "Internet Protocol v6", arp: "ARP", tcp: "TCP", udp: "UDP", icmp: "ICMP",
  dns: "DNS", http: "HTTP", tls: "TLS", ssl: "TLS", dhcp: "DHCP", quic: "QUIC", data: "Data",
};

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function label(key: string): string {
  return LAYER_LABEL[key] ?? key.replace(/_tree$/, "");
}

function TreeNode({
  k,
  v,
  depth,
  onFilter,
  onColumn,
}: {
  k: string;
  v: unknown;
  depth: number;
  onFilter: (field: string, value: string) => void;
  onColumn: (field: string) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  if (isObj(v)) {
    const entries = Object.entries(v);
    return (
      <div>
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-accent"
          style={{ paddingLeft: depth * 12 + 2 }}
        >
          {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
          <span className="font-medium">{label(k)}</span>
          <span className="text-muted-foreground">({entries.length})</span>
        </button>
        {open &&
          entries.map(([ck, cv]) => (
            <TreeNode key={ck} k={ck} v={cv} depth={depth + 1} onFilter={onFilter} onColumn={onColumn} />
          ))}
      </div>
    );
  }
  // Leaf field — clickable to filter / add as column.
  const val = String(v);
  return (
    <div
      className="group flex items-center gap-2 rounded px-1 py-0.5 hover:bg-accent"
      style={{ paddingLeft: depth * 12 + 16 }}
    >
      <span className="text-muted-foreground">{k}</span>
      <span className="break-all">{val || '""'}</span>
      <span className="ml-auto hidden shrink-0 gap-1 group-hover:flex">
        <button
          onClick={() => onFilter(k, val)}
          title="Apply as display filter"
          className="rounded border px-1 text-[10px] hover:bg-background"
        >
          <Filter className="h-3 w-3" />
        </button>
        <button
          onClick={() => onColumn(k)}
          title="Add as column"
          className="rounded border px-1 text-[10px] hover:bg-background"
        >
          <Columns3 className="h-3 w-3" />
        </button>
      </span>
    </div>
  );
}

function streamIndex(layer: unknown, field: string): number | null {
  if (!isObj(layer)) return null;
  const raw = layer[field];
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function PacketDetail({
  evidenceId,
  number,
  onApplyFilter,
  onAddColumn,
  onFollow,
}: {
  evidenceId?: string;
  number: number;
  onApplyFilter: (clause: string) => void;
  onAddColumn: (field: string) => void;
  /** Wireshark-style "Follow … Stream" for the packet's transport conversation. */
  onFollow?: (proto: "tcp" | "udp", stream: number) => void;
}) {
  const { data, isLoading, error } = usePacketDetail(evidenceId, number);
  const [showHex, setShowHex] = useState(false);

  if (isLoading)
    return (
      <p className="flex items-center gap-2 px-1 py-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Dissecting packet #{number}…
      </p>
    );
  if (error) return <p className="px-1 py-3 text-xs text-destructive">{problemMessage(error)}</p>;
  if (!data) return null;

  const tcpStream = streamIndex(data.layers.tcp, "tcp.stream");
  const udpStream = streamIndex(data.layers.udp, "udp.stream");

  return (
    <div className="space-y-2">
      {onFollow && (tcpStream !== null || udpStream !== null) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2">
          <span className="text-xs font-medium text-muted-foreground">Follow conversation:</span>
          {tcpStream !== null && (
            <Button size="sm" className="h-8 text-xs" onClick={() => onFollow("tcp", tcpStream)}>
              <Repeat className="h-3.5 w-3.5" /> Follow TCP Stream
            </Button>
          )}
          {udpStream !== null && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => onFollow("udp", udpStream)}
            >
              <Repeat className="h-3.5 w-3.5" /> Follow UDP Stream
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-2 lg:grid-cols-2">
      <Card className="min-w-0 p-2">
        <div className="mb-1 flex items-center justify-between px-1 text-xs">
          <span className="font-medium">Packet dissection</span>
          <span className="text-muted-foreground">click a field → filter / column</span>
        </div>
        <div className="max-h-[22rem] overflow-auto font-mono text-[11px]">
          {Object.entries(data.layers).map(([k, v]) => (
            <TreeNode
              key={k}
              k={k}
              v={v}
              depth={0}
              onFilter={(field, value) => onApplyFilter(filterClause(field, value))}
              onColumn={onAddColumn}
            />
          ))}
        </div>
      </Card>
      <Card className="min-w-0 p-2">
        <button
          onClick={() => setShowHex((s) => !s)}
          className="mb-1 flex w-full items-center justify-between px-1 text-xs"
        >
          <span className="font-medium">Packet bytes (hex)</span>
          <span className="text-primary underline">{showHex ? "hide" : "show"}</span>
        </button>
        {showHex && (
          <pre className="max-h-[22rem] overflow-auto rounded bg-muted/40 p-2 font-mono text-[10px] leading-tight">
            {data.hex || "(no bytes)"}
          </pre>
        )}
      </Card>
      </div>
    </div>
  );
}
