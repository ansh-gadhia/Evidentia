import { Filter } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { DataTable, MonoCell, type DataColumn } from "@/components/ui/data-table";
import { Input, SearchInput } from "@/components/ui/input";
import { KeyValueGrid } from "@/components/ui/key-value";
import { Modal } from "@/components/ui/modal";
import { cn, fmtCell, isScalar } from "@/lib/utils";

type Row = Record<string, unknown>;

/**
 * A spreadsheet-like result grid for Volatility plugin output — the table half of
 * the in-app "GUI Volatility". On top of the base DataTable it adds a global
 * search, per-column substring filters, click-to-sort columns, and a row-detail
 * popup. Columns are derived from the rows (scalar fields), with `preferred`
 * fields pinned to the front.
 */
export function VolResultTable({
  rows,
  preferred = [],
  danger = false,
  maxHeight = "max-h-[30rem]",
  emptyMessage = "No rows.",
  title,
}: {
  rows: Row[];
  preferred?: string[];
  danger?: boolean;
  maxHeight?: string;
  emptyMessage?: ReactNode;
  title?: string;
}) {
  const [q, setQ] = useState("");
  const [colFilters, setColFilters] = useState<Record<string, string>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [detail, setDetail] = useState<Row | null>(null);

  const columnKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const r of rows.slice(0, 300))
      for (const [k, v] of Object.entries(r)) if (!k.startsWith("__") && isScalar(v)) keys.add(k);
    const all = [...keys];
    const pref = preferred.filter((k) => keys.has(k));
    const rest = all.filter((k) => !pref.includes(k)).sort();
    return [...pref, ...rest];
  }, [rows, preferred]);

  const activeColFilters = useMemo(
    () => Object.entries(colFilters).filter(([, v]) => v.trim()),
    [colFilters],
  );

  const filtered = useMemo(() => {
    const gq = q.trim().toLowerCase();
    let out = rows.filter((r) => {
      if (gq && !columnKeys.some((c) => String(r[c] ?? "").toLowerCase().includes(gq)))
        return false;
      for (const [c, val] of activeColFilters)
        if (!String(r[c] ?? "").toLowerCase().includes(val.trim().toLowerCase())) return false;
      return true;
    });
    if (sortKey) {
      const k = sortKey;
      out = [...out].sort((a, b) => {
        const av = a[k];
        const bv = b[k];
        const an = Number(av);
        const bn = Number(bv);
        const numeric = av !== "" && bv !== "" && !Number.isNaN(an) && !Number.isNaN(bn);
        const c = numeric ? an - bn : String(av ?? "").localeCompare(String(bv ?? ""));
        return sortAsc ? c : -c;
      });
    }
    return out;
  }, [rows, columnKeys, q, activeColFilters, sortKey, sortAsc]);

  const toggleSort = (k: string) => {
    if (sortKey === k) setSortAsc((a) => !a);
    else {
      setSortKey(k);
      setSortAsc(true);
    }
  };

  const columns: DataColumn<Row>[] = columnKeys.map((c) => ({
    key: c,
    header: c,
    className: "whitespace-nowrap",
    onSort: () => toggleSort(c),
    sorted: sortKey === c ? (sortAsc ? "asc" : "desc") : undefined,
    render: (r) => <MonoCell>{fmtCell(r[c])}</MonoCell>,
  }));

  const clearAll = () => {
    setQ("");
    setColFilters({});
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${title ?? "rows"}…`}
          aria-label="Search rows"
          className="w-60"
        />
        {columnKeys.length > 0 && (
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            aria-pressed={showFilters}
            className={cn(
              "flex items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              (showFilters || activeColFilters.length > 0) && "bg-accent text-foreground",
            )}
          >
            <Filter className="h-3.5 w-3.5" /> Column filters
            {activeColFilters.length > 0 ? ` (${activeColFilters.length})` : ""}
          </button>
        )}
        {(q || activeColFilters.length > 0) && (
          <button type="button" onClick={clearAll} className="text-xs text-primary underline">
            clear
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {filtered.length} of {rows.length}
        </span>
      </div>

      {showFilters && columnKeys.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 rounded-lg border border-border/60 bg-muted/20 p-2">
          {columnKeys.map((c) => (
            <label key={c} className="flex items-center gap-1 text-[11px]">
              <span className="font-mono text-muted-foreground">{c}</span>
              <Input
                fieldSize="sm"
                value={colFilters[c] ?? ""}
                onChange={(e) => setColFilters((f) => ({ ...f, [c]: e.target.value }))}
                placeholder="filter…"
                aria-label={`Filter ${c}`}
                className="h-6 w-28 font-mono text-[11px]"
              />
            </label>
          ))}
        </div>
      )}

      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title="Row detail" size="md">
        {detail && <KeyValueGrid data={detail} />}
      </Modal>

      <DataTable
        columns={columns}
        rows={filtered}
        rowKey={(_, i) => String(i)}
        onRowClick={setDetail}
        isRowActive={(r) => detail === r}
        rowClassName={() => (danger ? "text-severity-high" : undefined)}
        maxHeight={maxHeight}
        emptyMessage={emptyMessage}
        dense
        footer={
          <span>
            {filtered.length} of {rows.length} rows · click a row for full detail · click a header
            to sort
          </span>
        }
      />
    </div>
  );
}
