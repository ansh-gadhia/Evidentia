import { type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The one data table for every dense forensic listing (memory rows, packets,
 * disk files, network findings…). Sticky header, capped-height scroll area,
 * footer status line, and — unlike the hand-rolled tables it replaces —
 * keyboard-operable rows (Tab + Enter/Space) when onRowClick is set.
 */
export interface DataColumn<T> {
  key: string;
  header: ReactNode;
  align?: "left" | "right";
  className?: string;
  render: (row: T, index: number) => ReactNode;
  /** When set, the header becomes a sort button showing ▲/▼ for `sorted`. */
  onSort?: () => void;
  sorted?: "asc" | "desc";
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  isRowActive,
  rowClassName,
  maxHeight = "max-h-[34rem]",
  footer,
  emptyMessage = "No rows.",
  loading = false,
  dense = false,
  className,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  onRowClick?: (row: T) => void;
  isRowActive?: (row: T) => boolean;
  rowClassName?: (row: T) => string | undefined;
  maxHeight?: string;
  footer?: ReactNode;
  emptyMessage?: ReactNode;
  loading?: boolean;
  dense?: boolean;
  className?: string;
}) {
  const cellPad = dense ? "px-2 py-1" : "px-3 py-1.5";
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <div className={cn("overflow-auto", maxHeight)}>
        <table className={cn("w-full", dense ? "text-xs" : "text-sm")}>
          <thead className="sticky top-0 z-10 bg-card text-xs uppercase tracking-wide text-muted-foreground shadow-sm">
            <tr className="border-b border-border/60">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={cn(
                    "whitespace-nowrap font-medium",
                    cellPad,
                    c.align === "right" ? "text-right" : "text-left",
                    c.onSort && "cursor-pointer select-none hover:text-foreground",
                    c.className,
                  )}
                  aria-sort={c.sorted ? (c.sorted === "asc" ? "ascending" : "descending") : undefined}
                  onClick={c.onSort}
                >
                  {c.header}
                  {c.sorted ? (c.sorted === "asc" ? " ▲" : " ▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i} className="border-b border-border/40">
                  {columns.map((c) => (
                    <td key={c.key} className={cellPad}>
                      <Skeleton className="h-3.5 w-full max-w-32" />
                    </td>
                  ))}
                </tr>
              ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length || 1}
                  className="px-3 py-10 text-center text-muted-foreground"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
            {!loading &&
              rows.map((r, i) => {
                const active = isRowActive?.(r) ?? false;
                return (
                  <tr
                    key={rowKey(r, i)}
                    onClick={onRowClick ? () => onRowClick(r) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onRowClick(r);
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                    className={cn(
                      "border-b border-border/40 transition-colors",
                      onRowClick &&
                        "cursor-pointer hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none",
                      active && "bg-primary/10",
                      rowClassName?.(r),
                    )}
                  >
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={cn(
                          cellPad,
                          c.align === "right" ? "text-right" : "text-left",
                          c.className,
                        )}
                      >
                        {c.render(r, i)}
                      </td>
                    ))}
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {footer && (
        <div className="flex items-center gap-3 border-t border-border/60 px-3 py-1.5 text-xs text-muted-foreground">
          {footer}
        </div>
      )}
    </Card>
  );
}

/** Mono table cell content — analyzer values are data, render them as data. */
export function MonoCell({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <span className={cn("font-mono text-xs", muted && "text-muted-foreground")}>{children}</span>
  );
}
