import {
  Activity,
  Biohazard,
  FileText,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  ScanSearch,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useLogout } from "@/api/hooks";
import { Footer } from "@/components/layout/Footer";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/ThemeProvider";
import { isAdmin, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/cases", label: "Cases", icon: FolderOpen },
  { to: "/network", label: "Network", icon: Network },
  { to: "/memory", label: "Memory", icon: Activity },
  { to: "/disk", label: "Disk", icon: HardDrive },
  { to: "/yara", label: "YARA", icon: ScanSearch },
  { to: "/malware", label: "Malware", icon: Biohazard },
  { to: "/reports", label: "Reports", icon: FileText },
  { to: "/settings", label: "Settings", icon: SlidersHorizontal },
];

// Admin-only destinations, rendered under a separate "Administration" group.
const ADMIN_NAV = [{ to: "/access", label: "Access Control", icon: ShieldCheck }];

function initials(email?: string): string {
  if (!email) return "—";
  return email.slice(0, 2).toUpperCase();
}

function BrandMark() {
  return (
    <div className="flex h-16 items-center gap-3 px-5">
      <img
        src="/brand/evidentia-shield.png"
        alt="Evidentia"
        className="h-9 w-9 shrink-0 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.35)]"
        draggable={false}
      />
      <div className="leading-tight">
        <div className="font-brand text-[15px] font-extrabold tracking-tight">Evidentia</div>
        <div className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          The Forensics Suite
        </div>
      </div>
    </div>
  );
}

type NavEntry = { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean };

function NavGroup({ title, items }: { title: string; items: NavEntry[] }) {
  return (
    <>
      <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
        {title}
      </div>
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cn(
              "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200",
              isActive
                ? "bg-primary/10 text-primary shadow-glow-sm"
                : "text-muted-foreground hover:translate-x-0.5 hover:bg-accent/60 hover:text-foreground",
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                className={cn(
                  "absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-brand transition-all duration-200",
                  isActive ? "opacity-100" : "opacity-0",
                )}
              />
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0 transition-transform",
                  !isActive && "group-hover:scale-110",
                )}
              />
              {label}
            </>
          )}
        </NavLink>
      ))}
    </>
  );
}

function NavItems({ admin }: { admin: boolean }) {
  return (
    <nav className="flex-1 space-y-1 px-3 py-2">
      <NavGroup title="Workspace" items={NAV} />
      {admin && (
        <div className="mt-3 space-y-1 border-t border-border/50 pt-2">
          <NavGroup title="Administration" items={ADMIN_NAV} />
        </div>
      )}
    </nav>
  );
}

export function AppShell() {
  const { theme, toggle } = useTheme();
  const user = useAuth((s) => s.user);
  const logoutMutation = useLogout();
  const admin = isAdmin(user);
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileNav, setMobileNav] = useState(false);

  // Navigating (any route change) closes the drawer; so does Escape.
  useEffect(() => setMobileNav(false), [location.pathname]);
  useEffect(() => {
    if (!mobileNav) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileNav(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileNav]);

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar (desktop) */}
      <aside className="glass hidden w-64 flex-col border-r border-border/60 md:flex">
        <BrandMark />
        <div className="mx-5 mb-2 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
        <NavItems admin={admin} />
      </aside>

      {/* Nav drawer (mobile) */}
      {mobileNav && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <div
            className="animate-fade-in absolute inset-0 bg-background/70 backdrop-blur-md"
            onClick={() => setMobileNav(false)}
          />
          <div className="glass animate-fade-in relative flex h-full w-72 flex-col border-r border-border/60">
            <div className="flex items-center justify-between pr-3">
              <BrandMark />
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation"
                onClick={() => setMobileNav(false)}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <div className="mx-5 mb-2 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
            <NavItems admin={admin} />
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="glass sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border/60 px-3 sm:px-5">
          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileNav(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="bg-brand flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold text-white shadow-glow-sm ring-2 ring-background">
              {initials(user?.email)}
            </span>
            <div className="leading-tight">
              <div className="text-sm font-medium">{user?.email ?? "Investigator"}</div>
              {user?.roles?.length ? (
                <div className="text-[11px] capitalize text-muted-foreground">
                  {user.roles.map((r) => r.name).join(" · ")}
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Log out"
              disabled={logoutMutation.isPending}
              onClick={() => {
                logoutMutation.mutate(undefined, { onSettled: () => navigate("/login") });
              }}
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main key={location.pathname} className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="animate-fade-in mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </main>

        {/* Static footer — sits OUTSIDE the scroll area, so it's always visible. */}
        <Footer />
      </div>
    </div>
  );
}
