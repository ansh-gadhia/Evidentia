import {
  ArrowRightLeft,
  Boxes,
  FileDown,
  Globe,
  KeyRound,
  Layers,
  Lock,
  Network,
  PackageOpen,
  ScrollText,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useEvidence, useFindings } from "@/api/hooks";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { DataTable, MonoCell, type DataColumn } from "@/components/ui/data-table";
import { SearchInput } from "@/components/ui/input";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, fmtCell, formatBytes, isScalar } from "@/lib/utils";
import { ExportObjectsView } from "@/components/case/network/ExportObjectsView";
import { PacketExplorer } from "@/components/case/network/PacketExplorer";
import { protoTone } from "@/components/case/network/util";
import type { Finding } from "@/types/api";

interface Pkt {
  no: string; time: string; src: string; dst: string; protocol: string; length: string; info: string;
}

const CATEGORY_VIEWS: {
  key: string; label: string; cat: string; icon: typeof Network; danger?: boolean; preferred: string[];
}[] = [
  { key: "conversation", label: "Conversations", cat: "network.conversation", icon: ArrowRightLeft, preferred: ["src", "dst", "packets", "bytes"] },
  { key: "dns", label: "DNS", cat: "network.dns", icon: Globe, preferred: ["query", "suspicious"] },
  { key: "http", label: "HTTP", cat: "network.http", icon: ScrollText, preferred: ["host", "uri", "user_agent"] },
  { key: "tls", label: "TLS", cat: "network.tls", icon: Lock, preferred: ["sni", "dst"] },
  { key: "credential", label: "Credentials", cat: "network.credential", icon: KeyRound, danger: true, preferred: ["protocol", "username", "password", "dst"] },
  { key: "file", label: "Files", cat: "network.file", icon: FileDown, preferred: ["host", "uri", "content_type", "risky_extension"] },
];

export function NetworkPanel({ caseId }: { caseId: string }) {
  const { data: findings, isLoading } = useFindings(caseId, { module: "network" });
  const { data: evidence } = useEvidence(caseId);
  const evidenceId = evidence?.find((e) => e.evidence_type === "pcap")?.id;
  const [active, setActive] = useState<string>("packets");
  const [rowDetail, setRowDetail] = useState<Record<string, unknown> | null>(null);
  const [search, setSearch] = useState("");

  const byCat = useMemo(() => {
    const g: Record<string, Finding[]> = {};
    for (const f of findings ?? []) (g[f.category] ??= []).push(f);
    return g;
  }, [findings]);

  const storedPackets = useMemo<Pkt[]>(
    () => ((byCat["network.packets"]?.[0]?.data?.packets ?? []) as Pkt[]),
    [byCat],
  );

  // Capture summary + protocol hierarchy + endpoints, derived from the stored list.
  const stats = useMemo(() => {
    let bytes = 0, tMin = Infinity, tMax = -Infinity;
    const proto: Record<string, { count: number; bytes: number }> = {};
    const endp: Record<string, { packets: number; bytes: number }> = {};
    for (const p of storedPackets) {
      const len = Number(p.length) || 0;
      const t = Number(p.time);
      bytes += len;
      if (!Number.isNaN(t)) { tMin = Math.min(tMin, t); tMax = Math.max(tMax, t); }
      (proto[p.protocol || "?"] ??= { count: 0, bytes: 0 }).count++;
      proto[p.protocol || "?"].bytes += len;
      for (const host of [p.src, p.dst]) {
        if (!host) continue;
        (endp[host] ??= { packets: 0, bytes: 0 }).packets++;
        endp[host].bytes += len;
      }
    }
    const hierarchy = Object.entries(proto)
      .map(([name, v]) => ({ name, ...v, pct: storedPackets.length ? (v.count / storedPackets.length) * 100 : 0 }))
      .sort((a, b) => b.count - a.count);
    const endpoints = Object.entries(endp).map(([address, v]) => ({ address, ...v })).sort((a, b) => b.packets - a.packets);
    return { bytes, duration: tMax > tMin ? tMax - tMin : 0, protocols: hierarchy.length, hierarchy, endpoints };
  }, [storedPackets]);

  if (isLoading)
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-28 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );

  if ((findings ?? []).length === 0) {
    return (
      <Card>
        <div className="py-8 text-center text-sm text-muted-foreground">
          No network capture analyzed yet. Upload a <strong>pcap/pcapng</strong> under{" "}
          <strong>Evidence</strong>, then run a <strong>network</strong> (TShark) job under{" "}
          <strong>Analysis</strong>.
        </div>
      </Card>
    );
  }

  const tabs: { key: string; label: string; icon: typeof Network; danger?: boolean; count?: number }[] = [];
  if (evidenceId) tabs.push({ key: "packets", label: "Packets", icon: Network });
  if (storedPackets.length) {
    tabs.push({ key: "hierarchy", label: "Protocol hierarchy", icon: Layers, count: stats.protocols });
    tabs.push({ key: "endpoints", label: "Endpoints", icon: Boxes, count: stats.endpoints.length });
  }
  for (const v of CATEGORY_VIEWS) {
    const n = byCat[v.cat]?.length ?? 0;
    if (n > 0) tabs.push({ key: v.key, label: v.label, icon: v.icon, danger: v.danger, count: n });
  }
  if (evidenceId) tabs.push({ key: "export", label: "Export objects", icon: PackageOpen });
  const selected = tabs.some((t) => t.key === active) ? active : tabs[0]?.key ?? "packets";

  const pktTotal = (byCat["network.packets"]?.[0]?.data?.total as number) ?? storedPackets.length;

  return (
    <div className="space-y-3">
      {storedPackets.length > 0 && (
        <Card className="flex flex-wrap items-center gap-x-6 gap-y-1 p-3 text-sm">
          <span className="flex items-center gap-1.5 font-medium"><Network className="h-4 w-4 text-primary" /> Capture</span>
          <span><span className="font-semibold tabular-nums">{pktTotal.toLocaleString()}</span> packets</span>
          <span><span className="font-semibold tabular-nums">{formatBytes(stats.bytes)}</span></span>
          <span><span className="font-semibold tabular-nums">{stats.duration.toFixed(2)}</span> s</span>
          <span><span className="font-semibold tabular-nums">{stats.protocols}</span> protocols</span>
          {(byCat["network.credential"]?.length ?? 0) > 0 && (
            <span className="font-semibold text-severity-high">{byCat["network.credential"]!.length} cleartext credential(s)</span>
          )}
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Chip
            key={t.key}
            active={t.key === selected}
            danger={t.danger}
            icon={t.icon}
            count={t.count}
            onClick={() => { setActive(t.key); setRowDetail(null); }}
          >
            {t.label}
          </Chip>
        ))}
      </div>

      {selected === "packets" && <PacketExplorer evidenceId={evidenceId} />}
      {selected === "export" && <ExportObjectsView evidenceId={evidenceId} />}

      {selected === "hierarchy" && (
        <DataTable
          columns={[
            {
              key: "name",
              header: "Protocol",
              render: (h) => <span className={cn("font-semibold", protoTone(h.name))}>{h.name}</span>,
            },
            { key: "count", header: "Packets", align: "right", render: (h) => <MonoCell>{h.count.toLocaleString()}</MonoCell> },
            { key: "pct", header: "%", align: "right", render: (h) => <MonoCell>{h.pct.toFixed(1)}%</MonoCell> },
            { key: "bytes", header: "Bytes", align: "right", render: (h) => <MonoCell>{formatBytes(h.bytes)}</MonoCell> },
          ]}
          rows={stats.hierarchy}
          rowKey={(h) => h.name}
        />
      )}

      {selected === "endpoints" && (
        <DataTable
          columns={[
            { key: "address", header: "Address", render: (e) => <MonoCell>{e.address}</MonoCell> },
            { key: "packets", header: "Packets", align: "right", render: (e) => <MonoCell>{e.packets.toLocaleString()}</MonoCell> },
            { key: "bytes", header: "Bytes", align: "right", render: (e) => <MonoCell>{formatBytes(e.bytes)}</MonoCell> },
          ]}
          rows={stats.endpoints}
          rowKey={(e) => e.address}
        />
      )}

      {CATEGORY_VIEWS.filter((v) => v.key === selected).map((v) => {
        const rows = (byCat[v.cat] ?? []).map((f) => (f.data ?? {}) as Record<string, unknown>);
        const keys = new Set<string>();
        for (const r of rows.slice(0, 300))
          for (const [k, val] of Object.entries(r)) if (!k.startsWith("__") && isScalar(val)) keys.add(k);
        const cols = [...v.preferred.filter((k) => keys.has(k)), ...[...keys].filter((k) => !v.preferred.includes(k)).sort()];
        const q = search.trim().toLowerCase();
        const visible = q ? rows.filter((r) => cols.some((c) => String(r[c] ?? "").toLowerCase().includes(q))) : rows;
        const tableColumns: DataColumn<Record<string, unknown>>[] = cols.map((c) => ({
          key: c,
          header: c,
          className: "whitespace-nowrap",
          render: (r) => <MonoCell>{fmtCell(r[c])}</MonoCell>,
        }));
        return (
          <div key={v.key} className="space-y-2">
            {v.key === "credential" && (
              <Card className="border-severity-high/40 bg-severity-high/5 p-3 text-xs text-muted-foreground">
                <strong className="text-severity-high">Cleartext credentials recovered from the capture.</strong>{" "}
                These travelled unencrypted (HTTP Basic, FTP/POP/IMAP, SMTP AUTH). Treat as compromised.
              </Card>
            )}
            <SearchInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${v.label}…`}
              aria-label={`Search ${v.label}`}
              className="w-64"
            />
            <DataTable
              columns={tableColumns}
              rows={visible}
              rowKey={(_, i) => String(i)}
              onRowClick={setRowDetail}
              isRowActive={(r) => rowDetail === r}
              rowClassName={() => (v.danger ? "text-severity-high" : undefined)}
              footer={<span>{visible.length} of {rows.length} {v.label} · click a row for detail</span>}
            />
          </div>
        );
      })}

      <Modal open={Boolean(rowDetail)} onClose={() => setRowDetail(null)} title="Detail" size="md">
        {rowDetail && <KeyValueGrid data={rowDetail} />}
      </Modal>
    </div>
  );
}
