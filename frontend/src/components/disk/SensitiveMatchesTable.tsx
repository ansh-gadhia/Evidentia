import { cn } from "@/lib/utils";
import { SENSITIVE_TONE, SENSITIVE_TONE_DEFAULT } from "@/lib/sensitive";
import type { Severity } from "@/types/api";

export interface SensitiveMatch {
  kind: string;
  label: string;
  severity: Severity;
  masked: string;
  context: string;
  ioc_type?: string | null;
  value: string | null;
}

/** Shared masked-hit table used by both the Disk Sensitive panel and the
 *  Findings explorer. `tone` colours the type chip by category sensitivity. */
export function SensitiveMatchesTable({
  matches,
  tone = false,
}: {
  matches: SensitiveMatch[];
  tone?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-left uppercase text-muted-foreground">
          <tr>
            <th className="py-1 pr-3">Type</th>
            <th className="py-1 pr-3">Value (masked)</th>
            <th className="py-1">Context</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m, i) => (
            <tr key={i} className="border-t border-border/40">
              <td className="whitespace-nowrap py-1 pr-3">
                {tone ? (
                  <span className={cn("rounded border px-1.5 py-0.5 font-medium", SENSITIVE_TONE[m.kind] ?? SENSITIVE_TONE_DEFAULT)}>
                    {m.label}
                  </span>
                ) : (
                  <span className="font-medium">{m.label}</span>
                )}
              </td>
              <td className="whitespace-nowrap py-1 pr-3 font-mono">{m.value ?? m.masked}</td>
              <td className="py-1 font-mono text-muted-foreground">…{m.context}…</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
