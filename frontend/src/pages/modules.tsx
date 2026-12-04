import { FileText } from "lucide-react";
import { Link } from "react-router-dom";
import { useCases } from "@/api/hooks";
import { DiskModuleView } from "@/components/module/DiskModuleView";
import { MemoryModuleView } from "@/components/module/MemoryModuleView";
import { NetworkModuleView } from "@/components/module/NetworkModuleView";
import { YaraModuleView } from "@/components/module/YaraModuleView";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

// The sidebar "module" landing pages are cross-case dashboards: each aggregates
// findings from every case the analyst can access into a purpose-built view
// (KPIs, priority signals, case-attributed explorers). See components/module/*.

export function NetworkModule() {
  return <NetworkModuleView />;
}

export function MemoryModule() {
  return <MemoryModuleView />;
}

export function DiskModule() {
  return <DiskModuleView />;
}

export function YaraModule() {
  return <YaraModuleView />;
}

export function ReportsLanding() {
  const { data: cases } = useCases();
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileText}
        eyebrow="Deliverables"
        title="Reports"
        description="Reports are generated per case from curated findings. Open a case and use its “Reports” tab to produce a PDF, HTML, or JSON report."
      />
      <Card className="overflow-hidden">
        <div className="divide-y divide-border/50">
          {cases?.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">No cases yet.</p>
          )}
          {cases?.map((c) => (
            <Link
              key={c.id}
              to={`/cases/${c.id}`}
              className="flex items-center justify-between px-4 py-3 text-sm hover:bg-accent"
            >
              <span className="font-medium">{c.title}</span>
              <span className="font-mono text-xs text-muted-foreground">{c.number}</span>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
