import { type LucideIcon } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Pill-shaped toggle used for every filter/selector row in the app: severity
 * filters, plugin selectors, network views, report sections. One look, all
 * panels. `danger` tints the inactive state for high-signal categories
 * (credentials, malfind) without shouting once active.
 */
export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  danger?: boolean;
  icon?: LucideIcon;
  count?: number;
}

export const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(
  ({ active = false, danger = false, icon: Icon, count, className, children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-all duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
        "disabled:pointer-events-none disabled:opacity-40",
        active
          ? "border-transparent bg-primary text-primary-foreground shadow-glow-sm"
          : danger
            ? "border-severity-high/40 text-severity-high hover:bg-severity-high/10"
            : "border-border/70 text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {children}
      {count !== undefined && (
        <span className={cn("tabular-nums", active ? "text-primary-foreground/80" : "opacity-60")}>
          {count}
        </span>
      )}
    </button>
  ),
);
Chip.displayName = "Chip";
