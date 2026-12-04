import { VirtualGalaxyLogo } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";

/**
 * The application status bar — a slim, always-visible footer pinned outside the
 * scroll area (see AppShell). Left: a live system-status indicator + version.
 * Right: the Virtual Galaxy company signature on a refined tile that glows on hover.
 * A slow light travels the top hairline. Balanced visual weight on both sides.
 */
export function Footer({ className }: { className?: string }) {
  const year = new Date().getFullYear();
  return (
    <footer
      className={cn(
        "glass relative z-20 shrink-0 overflow-hidden border-t border-border/60",
        className,
      )}
    >
      {/* Top hairline + a slow traveling light */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
        <div className="h-full w-1/4 animate-[indeterminate_7s_linear_infinite] bg-gradient-to-r from-transparent via-primary to-transparent" />
      </div>
      {/* faint brand wash under the company signature */}
      <div className="pointer-events-none absolute -right-12 bottom-0 h-20 w-80 translate-y-1/3 rounded-full bg-primary/10 blur-2xl" />

      <div className="relative mx-auto flex h-12 max-w-[1600px] items-center justify-between gap-4 px-5 sm:px-6">
        {/* Left: live status + version */}
        <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground/75">
          <span className="relative flex h-1.5 w-1.5" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-severity-low/70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-severity-low" />
          </span>
          <span className="font-medium tracking-wide">Operational</span>
          <span aria-hidden className="h-3 w-px bg-border/70" />
          <span className="font-mono text-[10px] tracking-wide text-muted-foreground/50">
            © {year} · v1.0
          </span>
        </div>

        {/* Right: company signature */}
        <a
          href="https://vgipl.com"
          target="_blank"
          rel="noreferrer"
          className="group inline-flex items-center gap-3"
          aria-label="Virtual Galaxy — vgipl.com"
          title="vgipl.com"
        >
          <span className="hidden font-mono text-[9px] uppercase tracking-[0.26em] text-muted-foreground/50 transition-colors duration-300 group-hover:text-muted-foreground/80 sm:inline">
            a product of
          </span>
          <span className="relative inline-flex items-center rounded-lg border border-border/50 bg-card/50 px-3 py-1 transition-all duration-300 group-hover:-translate-y-px group-hover:border-primary/40 group-hover:bg-card/80 group-hover:shadow-glow-sm">
            <span className="pointer-events-none absolute -inset-1 -z-10 rounded-lg bg-primary/20 opacity-0 blur-md transition-opacity duration-300 group-hover:opacity-100" />
            <VirtualGalaxyLogo className="h-5 w-auto transition-transform duration-300 group-hover:scale-[1.06]" />
          </span>
        </a>
      </div>
    </footer>
  );
}
