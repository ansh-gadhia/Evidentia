import { ChevronDown, type LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * Card with a toggleable header — Recycle Bin, unallocated files, the plugin
 * runner. `tone="danger"` tints the header icon for recovered-deletion surfaces.
 */
export function CollapsibleCard({
  icon: Icon,
  title,
  meta,
  actions,
  defaultOpen = true,
  tone = "default",
  children,
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  tone?: "default" | "danger";
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium",
          open && "border-b border-border/60",
          "bg-muted/40",
        )}
      >
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              tone === "danger" ? "text-severity-high" : "text-primary",
            )}
          />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {meta && <span className="shrink-0 text-xs font-normal text-muted-foreground">{meta}</span>}
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </button>
        {actions && <span className="flex shrink-0 items-center gap-2">{actions}</span>}
      </div>
      {open && children}
    </Card>
  );
}
