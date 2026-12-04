import {
  Activity,
  ArrowRight,
  Biohazard,
  Eye,
  EyeOff,
  Fingerprint,
  HardDrive,
  Lock,
  type LucideIcon,
  Mail,
  Network,
  ScanSearch,
  ShieldCheck,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { problemMessage } from "@/api/client";
import { useLogin } from "@/api/hooks";
import { EvidentiaLogo, VirtualGalaxyLogo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FEATURES: { icon: LucideIcon; label: string; desc: string }[] = [
  { icon: HardDrive, label: "Disk forensics", desc: "Sleuth Kit · carving · deleted-file recovery" },
  { icon: Activity, label: "Memory analysis", desc: "Volatility 3 · every plugin, on demand" },
  { icon: Network, label: "Network forensics", desc: "Wireshark-grade packet & stream analysis" },
  { icon: Biohazard, label: "Malware analysis", desc: "Static, sandbox-free triage & risk scoring" },
  { icon: ScanSearch, label: "YARA & IOCs", desc: "Custom rules · threat hunting · indicators" },
];

// Forensic tooling ticker — duplicated once so the -50% translate loops seamlessly.
const TICKER = [
  "SHA-256", "CHAIN OF CUSTODY", "VOLATILITY 3", "TSHARK", "SLEUTH KIT", "YARA",
  "IMPHASH", "ENTROPY", "IOC EXTRACTION", "E01 / RAW", "MFT", "PCAP", "AUDIT TRAIL",
];

/* ── Atmosphere ─────────────────────────────────────────────────────────── */

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.05'/%3E%3C/svg%3E\")";

function AnimatedBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {/* Aurora glows */}
      <div className="bg-brand absolute -left-40 -top-40 h-[36rem] w-[36rem] animate-aurora rounded-full opacity-30 blur-[130px]" />
      <div className="absolute -bottom-44 -right-32 h-[32rem] w-[32rem] animate-aurora rounded-full bg-fuchsia-500/25 blur-[130px] [animation-delay:-6s]" />
      <div className="absolute left-1/2 top-1/3 h-[24rem] w-[24rem] animate-aurora rounded-full bg-cyan-500/15 blur-[130px] [animation-delay:-11s]" />
      {/* Grid with a soft radial fade */}
      <div
        className="absolute inset-0 opacity-[0.16] [mask-image:radial-gradient(70%_60%_at_50%_42%,#000,transparent)]"
        style={{
          backgroundImage:
            "linear-gradient(hsl(var(--foreground)/0.12) 1px,transparent 1px),linear-gradient(90deg,hsl(var(--foreground)/0.12) 1px,transparent 1px)",
          backgroundSize: "44px 44px",
        }}
      />
      {/* Film grain + vignette for the cinematic finish */}
      <div className="absolute inset-0 mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_40%,transparent_55%,hsl(var(--background)/0.85))]" />
      {/* Floating motes */}
      {[
        "left-[12%] top-[22%] [animation-delay:-1s]",
        "left-[82%] top-[18%] [animation-delay:-3s]",
        "left-[68%] top-[72%] [animation-delay:-5s]",
        "left-[24%] top-[68%] [animation-delay:-2s]",
      ].map((pos) => (
        <span key={pos} className={cn("absolute h-1.5 w-1.5 animate-float rounded-full bg-primary/50", pos)} />
      ))}
    </div>
  );
}

/* ── Specimen chamber (brand panel) ─────────────────────────────────────── */

function ShieldEmblem() {
  return (
    <div className="relative flex h-44 w-44 items-center justify-center">
      <span className="absolute h-32 w-32 animate-pulse-ring rounded-full border border-white/40" />
      <span className="absolute h-32 w-32 animate-pulse-ring rounded-full border border-white/30 [animation-delay:-1.4s]" />
      {/* rotating conic halo */}
      <span
        className="absolute h-40 w-40 animate-spin-slow rounded-full opacity-60 blur-[2px]"
        style={{
          background:
            "conic-gradient(from 0deg, transparent, rgba(255,255,255,0.55), transparent 40%)",
          maskImage: "radial-gradient(circle, transparent 58%, #000 60%, #000 72%, transparent 74%)",
        }}
      />
      {/* tick marks — containment-ring instrumentation */}
      <span
        className="absolute h-[10.5rem] w-[10.5rem] rounded-full opacity-35"
        style={{
          background:
            "repeating-conic-gradient(from 0deg, rgba(255,255,255,0.9) 0deg 0.6deg, transparent 0.6deg 15deg)",
          maskImage: "radial-gradient(circle, transparent 88%, #000 89%)",
        }}
      />
      {/* shield + clipped scan line */}
      <div className="relative h-32 w-32 overflow-hidden rounded-2xl">
        <img
          src="/brand/evidentia-shield.png"
          alt="Evidentia"
          className="h-full w-full object-contain drop-shadow-[0_10px_30px_rgba(0,0,0,0.5)]"
          draggable={false}
        />
        <span className="absolute inset-x-0 top-0 h-10 animate-scan bg-gradient-to-b from-cyan-200/70 via-cyan-200/20 to-transparent" />
      </div>
    </div>
  );
}

function BrandPanel() {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setActive((i) => (i + 1) % FEATURES.length), 2800);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="bg-brand relative hidden flex-col justify-between overflow-hidden p-10 pb-8 text-white lg:flex">
      {/* lighting + CRT scanlines */}
      <div className="absolute inset-0 bg-[radial-gradient(40rem_22rem_at_-10%_-10%,rgba(255,255,255,0.25),transparent)]" />
      <div className="absolute inset-0 bg-[radial-gradient(30rem_22rem_at_110%_120%,rgba(0,0,0,0.4),transparent)]" />
      <div
        className="absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, rgba(255,255,255,0.035) 0 1px, transparent 1px 3px)",
        }}
      />

      {/* terminal stamp */}
      <div
        className="relative flex items-center justify-between font-mono text-[10px] tracking-[0.22em] text-white/55 animate-fade-up"
        style={{ animationDelay: "120ms" }}
      >
        <span>EVIDENTIA // ACCESS TERMINAL</span>
        <span className="flex items-center gap-1.5">
          SECURE
          <span className="inline-block h-2.5 w-[7px] animate-glow-pulse bg-emerald-300/90" />
        </span>
      </div>

      {/* Hero: emblem + oversized wordmark */}
      <div
        className="relative flex flex-col items-center text-center animate-fade-up"
        style={{ animationDelay: "220ms" }}
      >
        <ShieldEmblem />
        <div className="font-brand mt-4 text-5xl font-extrabold leading-none tracking-tight drop-shadow-[0_4px_18px_rgba(0,0,0,0.35)]">
          Evidentia
        </div>
        <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.34em] text-white/65">
          The Forensics Suite
        </div>
        <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/75">
          The digital forensics command center — acquire, analyze, and report with court-ready
          integrity.
        </p>
      </div>

      {/* Rotating capability spotlight */}
      <div className="relative space-y-2 animate-fade-up" style={{ animationDelay: "340ms" }}>
        {FEATURES.map((f, i) => {
          const on = i === active;
          return (
            <div
              key={f.label}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-1.5 transition-all duration-500",
                on
                  ? "border-white/30 bg-white/15 shadow-glow-sm"
                  : "border-transparent bg-white/0 opacity-60",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors",
                  on ? "bg-white/25" : "bg-white/10",
                )}
              >
                <f.icon className="h-4 w-4" />
              </span>
              <div className="min-w-0 leading-tight">
                <div className="text-sm font-semibold">{f.label}</div>
                <div className="truncate font-mono text-[10px] tracking-wide text-white/65">{f.desc}</div>
              </div>
              {on && (
                <span className="ml-auto h-1.5 w-1.5 shrink-0 animate-glow-pulse rounded-full bg-white" />
              )}
            </div>
          );
        })}
      </div>

      {/* tooling ticker */}
      <div
        className="relative -mx-10 mt-5 overflow-hidden border-t border-white/15 pt-3 animate-fade-up [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]"
        style={{ animationDelay: "460ms" }}
      >
        <div className="flex w-max animate-ticker gap-7 whitespace-nowrap font-mono text-[10px] tracking-[0.28em] text-white/45">
          {[...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="flex items-center gap-7">
              {t} <span className="text-white/25">·</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────────────────────── */

export function Login() {
  const navigate = useNavigate();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate("/") });
  };

  const inputCls =
    "h-11 w-full rounded-lg border border-input bg-background/60 pl-10 pr-10 text-sm transition-all duration-300 placeholder:text-muted-foreground/50 focus-visible:outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:shadow-glow-sm";

  const bracket =
    "pointer-events-none absolute h-6 w-6 border-primary/70 animate-fade-in [animation-delay:600ms]";

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4">
      <AnimatedBackdrop />

      {/* HUD corner brackets — the targeting reticle around the airlock */}
      <div className="relative z-10 w-full max-w-5xl p-3">
        <span className={cn(bracket, "left-0 top-0 rounded-tl border-l-2 border-t-2")} />
        <span className={cn(bracket, "right-0 top-0 rounded-tr border-r-2 border-t-2")} />
        <span className={cn(bracket, "bottom-0 left-0 rounded-bl border-b-2 border-l-2")} />
        <span className={cn(bracket, "bottom-0 right-0 rounded-br border-b-2 border-r-2")} />

        {/* Orbiting-light frame: an oversized conic layer spins behind a 1px inset */}
        <div className="animate-fade-up relative overflow-hidden rounded-2xl p-px shadow-elevated">
          <div
            className="absolute -inset-[150%] animate-spin-slow"
            style={{
              background:
                "conic-gradient(from 0deg, transparent 0%, hsl(var(--brand-1)/0.9) 6%, hsl(var(--brand-3)/0.9) 11%, transparent 18%, transparent 50%, hsl(var(--brand-2)/0.5) 56%, transparent 62%)",
            }}
          />
          <div className="absolute inset-0 rounded-2xl border border-border/60" />

          <div className="relative grid overflow-hidden rounded-[calc(1rem-1px)] bg-card/60 backdrop-blur-xl lg:grid-cols-2">
            <BrandPanel />

            {/* Access console (form) */}
            <div className="glass relative flex flex-col justify-center p-8 sm:p-10">
              <div className="mb-7 animate-fade-up" style={{ animationDelay: "160ms" }}>
                <div className="mb-5 lg:hidden">
                  <EvidentiaLogo size={48} wordmarkClassName="text-2xl" />
                </div>
                <div className="mb-2 font-mono text-[10px] font-medium tracking-[0.3em] text-primary/90">
                  SECURE ACCESS
                </div>
                <h1 className="font-brand text-[1.8rem] font-bold tracking-tight">Welcome back</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Sign in to your forensics workspace to continue.
                </p>
              </div>

              <form onSubmit={onSubmit} className="space-y-4">
                <div className="animate-fade-up space-y-1.5" style={{ animationDelay: "240ms" }}>
                  <label htmlFor="email" className="text-sm font-medium">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/70" />
                    <input
                      id="email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputCls}
                      placeholder="you@agency.gov"
                    />
                  </div>
                </div>

                <div className="animate-fade-up space-y-1.5" style={{ animationDelay: "320ms" }}>
                  <label htmlFor="password" className="text-sm font-medium">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/70" />
                    <input
                      id="password"
                      type={showPw ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={inputCls}
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={showPw ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {login.isError && (
                  <p className="animate-fade-in rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {problemMessage(login.error)}
                  </p>
                )}

                <div className="animate-fade-up" style={{ animationDelay: "400ms" }}>
                  <Button
                    type="submit"
                    size="lg"
                    className="group relative w-full overflow-hidden"
                    disabled={login.isPending}
                  >
                    {/* sheen sweep */}
                    <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/20 transition-transform duration-700 ease-out group-hover:translate-x-[400%]" />
                    {login.isPending ? (
                      "Verifying credentials…"
                    ) : (
                      <>
                        Sign in
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                      </>
                    )}
                  </Button>
                </div>
              </form>

              <div
                className="mt-6 flex items-center justify-between font-mono text-[10px] tracking-wider text-muted-foreground animate-fade-up"
                style={{ animationDelay: "480ms" }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-severity-low" /> ENCRYPTED SESSION
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Fingerprint className="h-3.5 w-3.5 text-primary" /> AUDITED ACCESS
                </span>
              </div>

              {/* Company branding — theme-aware Virtual Galaxy logo */}
              <div
                className="mt-6 flex flex-col items-center gap-2.5 border-t border-border/50 pt-5 animate-fade-up"
                style={{ animationDelay: "560ms" }}
              >
                <span className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  A Virtual Galaxy product
                </span>
                <a
                  href="https://vgipl.com"
                  target="_blank"
                  rel="noreferrer"
                  className="transition-all duration-300 hover:scale-[1.04] hover:opacity-90"
                  aria-label="Virtual Galaxy — vgipl.com"
                >
                  <VirtualGalaxyLogo className="h-12 w-auto" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
