import { type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Consistent empty state. `variant="brand"` (gradient icon tile) is for primary
 * "nothing here yet, go do the thing" moments; `variant="subtle"` is for
 * secondary in-panel empties so they don't compete for attention.
 */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  variant = "subtle",
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  variant?: "brand" | "subtle";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-5 py-12 text-center", className)}>
      <span
        className={cn(
          "flex items-center justify-center rounded-2xl",
          variant === "brand"
            ? "bg-brand h-12 w-12 text-white shadow-glow-sm"
            : "h-11 w-11 border border-border/60 bg-muted/40 text-muted-foreground",
        )}
      >
        <Icon className={variant === "brand" ? "h-6 w-6" : "h-5 w-5"} />
      </span>
      <div>
        <p className="text-sm font-medium">{title}</p>
        {hint && <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}
