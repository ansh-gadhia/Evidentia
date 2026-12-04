import type { Config } from "tailwindcss";

// Design tokens are driven by CSS variables (see src/index.css) so dark mode and
// theming are centralized. Mirrors the shadcn/ui token convention.
const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: { center: true, padding: "2rem", screens: { "2xl": "1400px" } },
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        brand: ["Montserrat", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        // Severity palette used across forensic dashboards.
        severity: {
          info: "hsl(215 20% 65%)",
          low: "hsl(142 71% 45%)",
          medium: "hsl(38 92% 50%)",
          high: "hsl(25 95% 53%)",
          critical: "hsl(0 84% 60%)",
        },
      },
      borderRadius: {
        "2xl": "calc(var(--radius) + 8px)",
        xl: "calc(var(--radius) + 4px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "0 1px 2px hsl(220 40% 4% / 0.06), 0 12px 28px -16px hsl(220 40% 4% / 0.45)",
        elevated: "0 2px 6px hsl(220 40% 4% / 0.10), 0 28px 56px -24px hsl(220 40% 4% / 0.6)",
        glow: "0 10px 32px -10px hsl(var(--primary) / 0.55)",
        "glow-sm": "0 6px 18px -8px hsl(var(--primary) / 0.5)",
      },
      keyframes: {
        // Indeterminate progress: slide a partial bar left→right and back.
        indeterminate: {
          "0%": { transform: "translateX(-120%)" },
          "100%": { transform: "translateX(320%)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
        "glow-pulse": {
          "0%, 100%": { opacity: "0.55" },
          "50%": { opacity: "1" },
        },
        // ── Login / brand ambience ──────────────────────────────────────────
        aurora: {
          "0%, 100%": { transform: "translate3d(0,0,0) scale(1)", opacity: "0.7" },
          "33%": { transform: "translate3d(6%,-4%,0) scale(1.12)", opacity: "1" },
          "66%": { transform: "translate3d(-5%,5%,0) scale(0.95)", opacity: "0.8" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-14px)" },
        },
        "spin-slow": { to: { transform: "rotate(360deg)" } },
        scan: {
          "0%": { transform: "translateY(-120%)", opacity: "0" },
          "10%, 90%": { opacity: "1" },
          "100%": { transform: "translateY(120%)", opacity: "0" },
        },
        sheen: {
          "0%": { backgroundPosition: "-150% 0" },
          "60%, 100%": { backgroundPosition: "250% 0" },
        },
        ticker: { to: { transform: "translateX(-50%)" } },
        "pulse-ring": {
          "0%": { transform: "scale(0.85)", opacity: "0.6" },
          "100%": { transform: "scale(1.6)", opacity: "0" },
        },
      },
      animation: {
        indeterminate: "indeterminate 1.1s ease-in-out infinite",
        shimmer: "shimmer 1.6s infinite",
        "glow-pulse": "glow-pulse 2.4s ease-in-out infinite",
        aurora: "aurora 16s ease-in-out infinite",
        float: "float 7s ease-in-out infinite",
        "spin-slow": "spin-slow 28s linear infinite",
        scan: "scan 4.5s cubic-bezier(0.4,0,0.2,1) infinite",
        sheen: "sheen 5s ease-in-out infinite",
        ticker: "ticker 26s linear infinite",
        "pulse-ring": "pulse-ring 2.8s ease-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
