import { MonitorSmartphone, ShieldCheck, Shield, Users } from "lucide-react";
import { useState } from "react";
import { RolesPanel } from "@/components/admin/RolesPanel";
import { SessionsPanel } from "@/components/admin/SessionsPanel";
import { UsersPanel } from "@/components/admin/UsersPanel";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type Tab = "users" | "roles" | "sessions";

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "users", label: "Users", icon: Users },
  { id: "roles", label: "Roles & permissions", icon: Shield },
  { id: "sessions", label: "Sessions & login log", icon: MonitorSmartphone },
];

export function AdminAccess() {
  const [tab, setTab] = useState<Tab>("users");

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ShieldCheck}
        eyebrow="Administration"
        title="Access Control"
        description="Create user accounts, assign roles, and define what each role can do. Roles map to permissions that the API enforces on every request."
      />

      <div className="inline-flex rounded-lg border border-border/60 bg-muted/30 p-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-all duration-200",
              tab === id
                ? "bg-brand text-white shadow-glow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div key={tab} className="animate-fade-in">
        {tab === "users" && <UsersPanel />}
        {tab === "roles" && <RolesPanel />}
        {tab === "sessions" && <SessionsPanel />}
      </div>
    </div>
  );
}
