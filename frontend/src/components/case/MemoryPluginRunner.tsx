import { AlertTriangle, BookOpen, Loader2, Play, Terminal } from "lucide-react";
import { useMemo, useState } from "react";
import { problemMessage } from "@/api/client";
import { useRunMemoryPlugin } from "@/api/hooks";
import { VolResultTable } from "@/components/case/memory/VolResultTable";
import { Button } from "@/components/ui/button";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MEMORY_PREFERRED_COLUMNS, VOL_CATALOG, type VolPlugin } from "@/lib/volatilityPlugins";

const ALL_PLUGINS: VolPlugin[] = VOL_CATALOG.flatMap((c) => c.plugins);

export function MemoryPluginRunner({ evidenceId }: { evidenceId?: string }) {
  const [plugin, setPlugin] = useState("");
  const [pid, setPid] = useState("");
  const [browse, setBrowse] = useState(true);
  const run = useRunMemoryPlugin(evidenceId);

  const selectedMeta = useMemo(() => ALL_PLUGINS.find((p) => p.name === plugin) ?? null, [plugin]);
  const rows = run.data?.rows ?? [];

  const submit = (name?: string) => {
    const p = (name ?? plugin).trim();
    if (!p || !evidenceId) return;
    if (name) setPlugin(name);
    run.mutate({ plugin: p, pid: pid ? Number(pid) : undefined });
  };

  return (
    <CollapsibleCard
      icon={Terminal}
      title="GUI Volatility — run any plugin"
      actions={
        (run.data || run.isError) && (
          <button
            onClick={() => run.reset()}
            className="text-xs font-normal text-muted-foreground underline transition-colors hover:text-foreground"
          >
            Clear results
          </button>
        )
      }
    >
      <div className="space-y-3 p-3">
        {/* Run bar */}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            list="vol-plugins"
            fieldSize="sm"
            value={plugin}
            onChange={(e) => setPlugin(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="windows.cmdscan.CmdScan"
            aria-label="Volatility plugin"
            className="w-80 font-mono"
          />
          <datalist id="vol-plugins">
            {ALL_PLUGINS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.label}
              </option>
            ))}
          </datalist>
          <Input
            fieldSize="sm"
            value={pid}
            onChange={(e) => setPid(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="PID (opt)"
            aria-label="Process ID (optional)"
            className="w-24"
          />
          <Button size="sm" onClick={() => submit()} disabled={!plugin.trim() || !evidenceId || run.isPending}>
            {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run
          </Button>
          <Button size="sm" variant="outline" onClick={() => setBrowse((b) => !b)} aria-pressed={browse}>
            <BookOpen className="h-3.5 w-3.5" /> {browse ? "Hide" : "Browse"} plugins
          </Button>
          {!evidenceId && (
            <span className="text-xs text-muted-foreground">No memory evidence in this case.</span>
          )}
        </div>

        {selectedMeta && (
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{selectedMeta.label}</span> — {selectedMeta.desc}{" "}
            <span className="font-mono opacity-70">({selectedMeta.name})</span>
          </p>
        )}

        {/* Categorized plugin catalogue with one-line descriptions */}
        {browse && (
          <div className="max-h-[24rem] space-y-3 overflow-auto rounded-lg border border-border/60 bg-muted/10 p-2.5">
            {VOL_CATALOG.map((cat) => (
              <div key={cat.category}>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80">
                  {cat.category}
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {cat.plugins.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      title={p.name}
                      onClick={() => setPlugin(p.name)}
                      onDoubleClick={() => submit(p.name)}
                      className={cn(
                        "rounded-md border px-2 py-1.5 text-left transition-all hover:-translate-y-px hover:border-primary/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                        plugin === p.name ? "border-primary/50 bg-primary/10" : "border-border/60",
                      )}
                    >
                      <div className="flex items-center gap-1 text-xs font-medium">
                        {p.danger && <AlertTriangle className="h-3 w-3 shrink-0 text-severity-high" />}
                        <span className="truncate">{p.label}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{p.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="pt-1 text-[10px] text-muted-foreground">
              Click to select · double-click to run · or type any plugin path above.
            </p>
          </div>
        )}

        {run.isError && <p className="text-xs text-destructive">{problemMessage(run.error)}</p>}

        {run.isPending && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Running on the image — the first plugin
            warms the symbol cache and is slowest…
          </p>
        )}

        {run.data && !run.isPending && (
          <VolResultTable
            rows={rows}
            preferred={MEMORY_PREFERRED_COLUMNS}
            title={selectedMeta?.label ?? "results"}
            danger={selectedMeta?.danger}
            emptyMessage="Plugin returned no rows."
          />
        )}
        {run.data?.truncated && (
          <p className="text-[11px] text-muted-foreground">
            Showing first {rows.length} of {run.data.total} rows (truncated).
          </p>
        )}
      </div>
    </CollapsibleCard>
  );
}
