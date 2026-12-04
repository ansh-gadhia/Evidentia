import { type ReactNode } from "react";
import { cn, fmtCell } from "@/lib/utils";

/**
 * The detail grid used by every row-inspector modal (memory rows, packets,
 * network findings, audit entries). Accepts either raw `data` (keys starting
 * with "__" are dropped, values formatted via fmtCell) or pre-built `pairs`.
 */
export function KeyValueGrid({
  data,
  pairs,
  columns = 2,
  className,
}: {
  data?: Record<string, unknown>;
  pairs?: [string, ReactNode][];
  columns?: 1 | 2;
  className?: string;
}) {
  const entries: [string, ReactNode][] =
    pairs ??
    Object.entries(data ?? {})
      .filter(([k]) => !k.startsWith("__"))
      .map(([k, v]) => [k, fmtCell(v)]);

  if (entries.length === 0)
    return <p className="text-sm text-muted-foreground">No structured data.</p>;

  return (
    <dl
      className={cn(
        "grid grid-cols-1 gap-x-8 gap-y-1 text-xs",
        columns === 2 && "sm:grid-cols-2",
        className,
      )}
    >
      {entries.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 border-b border-border/40 py-1.5">
          <dt className="shrink-0 text-muted-foreground">{k}</dt>
          <dd className="break-all text-right font-mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
