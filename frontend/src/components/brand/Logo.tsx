import { cn } from "@/lib/utils";

/**
 * Evidentia product mark — the CyberSentinel shield emblem + the "Evidentia"
 * wordmark set in the brand face (Montserrat), matching the CyberSentinel logo.
 */
export function EvidentiaLogo({
  size = 40,
  withWordmark = true,
  tagline = false,
  className,
  wordmarkClassName,
  onDark = false,
}: {
  size?: number;
  withWordmark?: boolean;
  tagline?: boolean;
  className?: string;
  wordmarkClassName?: string;
  /** Place the shield on a soft light tile so it reads on a colored/gradient panel. */
  onDark?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span
        className={cn(
          "relative flex shrink-0 items-center justify-center",
          onDark && "rounded-xl bg-white/90 p-1 shadow-glow-sm ring-1 ring-white/40",
        )}
        style={{ width: size, height: size }}
      >
        <img
          src="/brand/evidentia-shield.png"
          alt="Evidentia"
          width={size}
          height={size}
          className="h-full w-full object-contain"
          draggable={false}
        />
      </span>
      {withWordmark && (
        <span className="leading-none">
          <span
            className={cn(
              "font-brand block text-[1.35rem] font-extrabold tracking-tight",
              wordmarkClassName,
            )}
          >
            Evidentia
          </span>
          {tagline && (
            <span
              className={cn(
                "mt-1 block text-[10px] font-medium uppercase tracking-[0.2em]",
                onDark ? "text-white/70" : "text-muted-foreground",
              )}
            >
              Detect · Defend · Comply
            </span>
          )}
        </span>
      )}
    </div>
  );
}

/**
 * Virtual Galaxy company logo.
 *  - `variant="auto"` (default) is theme-aware: the dark-on-light artwork shows in
 *    light mode, the white-on-dark artwork in dark mode (two siblings toggled by the
 *    `dark` class — NOT a <picture>, which only renders its single <img>).
 *  - `variant="white"` / `"black"` force one artwork (e.g. white on a dark panel).
 */
export function VirtualGalaxyLogo({
  className,
  variant = "auto",
}: {
  className?: string;
  variant?: "auto" | "white" | "black";
}) {
  if (variant !== "auto") {
    const src = variant === "white" ? "/brand/vg-white.png" : "/brand/vg-black.png";
    return (
      <img
        src={src}
        alt="Virtual Galaxy"
        className={cn("object-contain", className)}
        draggable={false}
      />
    );
  }
  return (
    <span className="inline-flex">
      <img
        src="/brand/vg-black.png"
        alt="Virtual Galaxy"
        className={cn("block object-contain dark:hidden", className)}
        draggable={false}
      />
      <img
        src="/brand/vg-white.png"
        alt="Virtual Galaxy"
        className={cn("hidden object-contain dark:block", className)}
        draggable={false}
      />
    </span>
  );
}
