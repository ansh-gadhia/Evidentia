import { type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";

/**
 * Consistent page header: optional gradient icon tile + eyebrow, a tracking-tight
 * title, supporting copy, and a right-aligned actions slot.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  icon: Icon,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-start gap-3.5">
        {Icon && (
          <span className="bg-brand mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-glow-sm">
            <Icon className="h-5 w-5" strokeWidth={2.2} />
          </span>
        )}
        <div>
          {eyebrow && (
            <div className="mb-0.5 text-xs font-medium uppercase tracking-wider text-primary/80">{eyebrow}</div>
          )}
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
          {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
