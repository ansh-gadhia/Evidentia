import { useFindings, useIndicators } from "@/api/hooks";
import { FindingsExplorer } from "@/components/findings/FindingsExplorer";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function FindingsPanel({ caseId }: { caseId: string }) {
  const { data: findings, isLoading } = useFindings(caseId);
  const { data: indicators } = useIndicators(caseId);

  return (
    <div className="space-y-4">
      <FindingsExplorer findings={findings} isLoading={isLoading} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Indicators of compromise ({indicators?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {indicators?.length === 0 ? (
            <p className="text-sm text-muted-foreground">No indicators extracted yet.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {indicators?.map((i) => (
                <span key={i.id} className="rounded border px-2 py-0.5 font-mono text-xs">
                  <span className="text-muted-foreground">{i.ioc_type}:</span> {i.value}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
