// Shared helpers for the Wireshark-style network views.

const PROTO_TONE: { re: RegExp; cls: string }[] = [
  { re: /^DNS/i, cls: "text-blue-500" },
  { re: /(TLS|SSL)/i, cls: "text-violet-500" },
  { re: /^HTTP/i, cls: "text-emerald-600" },
  { re: /^TCP/i, cls: "text-sky-500" },
  { re: /^UDP/i, cls: "text-cyan-600" },
  { re: /^(ARP|RARP)/i, cls: "text-amber-600" },
  { re: /^ICMP/i, cls: "text-rose-500" },
  { re: /(DHCP|BOOTP)/i, cls: "text-teal-600" },
];
export const protoTone = (p: string) =>
  PROTO_TONE.find((x) => x.re.test(p))?.cls ?? "text-foreground";

export function fmtVal(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

// Wireshark coalesces Source/Destination across IP/IPv6/Ethernet.
export function srcOf(r: Record<string, string>): string {
  return r["ip.src"] || r["ipv6.src"] || r["eth.src"] || "";
}
export function dstOf(r: Record<string, string>): string {
  return r["ip.dst"] || r["ipv6.dst"] || r["eth.dst"] || "";
}

// Build a display-filter clause "field == value", quoting non-literal values.
export function filterClause(field: string, value: string): string {
  const bare = /^[0-9a-fA-F.:x-]+$/.test(value);
  return `${field} ${bare ? "==" : '=='} ${bare ? value : `"${value.replace(/"/g, '\\"')}"`}`;
}
