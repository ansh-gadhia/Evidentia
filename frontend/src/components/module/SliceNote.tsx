import { Info } from "lucide-react";

/**
 * Honest disclosure for the cross-case dashboards: headline KPIs are exact
 * (from /me/module-summary), but the browsable tables below render the most
 * recent slice of findings (the /me/findings cap). Only shown when the corpus
 * is larger than what's loaded, so it never nags on small datasets.
 */
export function SliceNote({ loaded, total, noun = "findings" }: { loaded: number; total: number; noun?: string }) {
  if (total <= loaded) return null;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
      <Info className="h-3.5 w-3.5 shrink-0" />
      <span>
        Headline totals are exact across all cases. The tables below browse the{" "}
        <strong className="text-foreground">{loaded.toLocaleString()}</strong> most recent {noun} of{" "}
        <strong className="text-foreground">{total.toLocaleString()}</strong> — open a case for its
        complete results.
      </span>
    </div>
  );
}
