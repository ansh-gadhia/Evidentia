import { ChevronDown, Search } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Form primitives — every text field, select, textarea, and checkbox in the app
 * shares this one focus/border treatment so forms feel like one product.
 * `fieldSize="sm"` is the dense-toolbar variant used inside data panels.
 */

const base =
  "w-full rounded-lg border border-input bg-background/60 transition-all " +
  "placeholder:text-muted-foreground/60 " +
  "focus-visible:outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/40 " +
  "disabled:cursor-not-allowed disabled:opacity-50";

const SIZES = {
  default: "h-10 px-3.5 text-sm",
  sm: "h-8 px-2.5 text-xs",
} as const;

export type FieldSize = keyof typeof SIZES;

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  fieldSize?: FieldSize;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, fieldSize = "default", ...props }, ref) => (
    <input ref={ref} className={cn(base, SIZES[fieldSize], className)} {...props} />
  ),
);
Input.displayName = "Input";

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  fieldSize?: FieldSize;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, fieldSize = "default", children, ...props }, ref) => (
    <span className={cn("relative inline-flex w-full items-center")}>
      <select
        ref={ref}
        className={cn(base, SIZES[fieldSize], "appearance-none pr-8", className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className={cn(
          "pointer-events-none absolute right-2.5 text-muted-foreground",
          fieldSize === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
        )}
      />
    </span>
  ),
);
Select.displayName = "Select";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(base, "p-3 text-sm", className)} {...props} />
));
Textarea.displayName = "Textarea";

/** Search field with a leading icon; `fieldSize="sm"` for toolbars. */
export const SearchInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, fieldSize = "sm", ...props }, ref) => (
    <span className="relative inline-flex items-center">
      <Search
        className={cn(
          "pointer-events-none absolute left-2.5 text-muted-foreground/70",
          fieldSize === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
        )}
      />
      <Input
        ref={ref}
        type="search"
        fieldSize={fieldSize}
        className={cn(fieldSize === "sm" ? "pl-8" : "pl-9", className)}
        {...props}
      />
    </span>
  ),
);
SearchInput.displayName = "SearchInput";

/** Labeled checkbox row — used for dense toolbar toggles. */
export function Checkbox({
  label,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label
      className={cn(
        "inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground",
        props.disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <input
        type="checkbox"
        className="h-3.5 w-3.5 cursor-pointer rounded border-input accent-[hsl(var(--primary))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        {...props}
      />
      {label}
    </label>
  );
}
