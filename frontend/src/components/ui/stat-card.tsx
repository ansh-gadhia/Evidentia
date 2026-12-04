import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Premium KPI card: gradient icon tile, oversized metric, optional hint, and a
 * hover glow. Entrance is staggered via the `index` prop.
 */
export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  accent = "default",
  loading = false,
  index = 0,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  hint?: string;
  accent?: "default" | "high" | "critical" | "low";
  loading?: boolean;
  index?: number;
}) {
  const valueTone =
    accent === "critical"
      ? "text-severity-critical"
      : accent === "high"
        ? "text-severity-high"
        : accent === "low"
          ? "text-severity-low"
          : "text-foreground";

  return (
    <div
      className="surface group animate-fade-up relative overflow-hidden rounded-xl border border-border/70 p-5 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-elevated"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      {/* Corner glow that intensifies on hover. */}
      <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-primary/20 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100" />

      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className="bg-brand flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white shadow-glow-sm">
          <Icon className="h-5 w-5" strokeWidth={2.2} />
        </span>
      </div>

      <div className="mt-3">
        {loading ? (
          <Skeleton className="h-9 w-20" />
        ) : (
          <div className={cn("text-3xl font-semibold tracking-tight tabular-nums", valueTone)}>{value}</div>
        )}
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}
