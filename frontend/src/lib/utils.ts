import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge conditional class names with Tailwind conflict resolution. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Human-readable byte size. */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

/** True for values a data table can render directly in a cell. */
export function isScalar(v: unknown): boolean {
  return v === null || ["string", "number", "boolean"].includes(typeof v);
}

/** Uniform cell formatting for analyzer output (memory rows, packets, findings). */
export function fmtCell(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return v.replace("T", " ").replace(/\.\d+(\+00:00)?$/, "");
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Compact "YYYY-MM-DD HH:MM:SS" from an ISO timestamp (or em-dash). */
export function fmtTimestamp(iso?: string | null): string {
  return iso ? iso.replace("T", " ").slice(0, 19) : "—";
}
