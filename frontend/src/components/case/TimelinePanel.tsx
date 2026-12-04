import { CalendarClock } from "lucide-react";
import { useTimeline } from "@/api/hooks";
import { SeverityBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export function TimelinePanel({ caseId }: { caseId: string }) {
  const { data: events } = useTimeline(caseId);

  if (events?.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={CalendarClock}
          title="No timeline events"
          hint="Run a disk analysis (with timeline) or other modules that produce timestamped findings."
        />
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="relative space-y-0 border-l-2 border-border pl-6">
        {events?.map((e) => (
          <div key={e.finding_id + e.timestamp} className="relative pb-5 last:pb-0">
            <span className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-primary bg-background shadow-glow-sm" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{e.timestamp}</span>
              <SeverityBadge severity={e.severity} />
            </div>
            <div className="mt-0.5 text-sm">{e.title}</div>
            <div className="font-mono text-xs text-muted-foreground">{e.source}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}
