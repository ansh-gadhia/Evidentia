import { useMemo } from "react";
import { useCases } from "@/api/hooks";
import { isScalar } from "@/lib/utils";
import type { Case, Finding, ModuleSummary } from "@/types/api";

/**
 * Shared plumbing for the cross-case module dashboards (Network, Memory).
 *
 * These landing pages aggregate findings from *every* case the analyst can see,
 * so — unlike the in-case panels — each row must say which case it came from and
 * link back to it. Helpers here keep that attribution and the dynamic column
 * derivation consistent across modules. (Case attribution UI lives in CaseTag.)
 */

/** id → Case, for attributing a finding to its investigation. */
export function useCaseMap(): Map<string, Case> {
  const { data: cases } = useCases();
  return useMemo(() => new Map((cases ?? []).map((c) => [c.id, c])), [cases]);
}

/**
 * Ordered scalar column keys derived from a set of analyzer rows: `preferred`
 * fields pinned to the front, the rest alphabetical, internal `__` keys dropped.
 */
export function deriveColumns(rows: Record<string, unknown>[], preferred: string[]): string[] {
  const keys = new Set<string>();
  for (const r of rows.slice(0, 400))
    for (const [k, v] of Object.entries(r))
      if (!k.startsWith("__") && isScalar(v)) keys.add(k);
  return [
    ...preferred.filter((k) => keys.has(k)),
    ...[...keys].filter((k) => !preferred.includes(k)).sort(),
  ];
}

/** Group findings by their category (e.g. `network.dns`, `memory.pslist`). */
export function groupByCategory(findings: Finding[] | undefined): Record<string, Finding[]> {
  const g: Record<string, Finding[]> = {};
  for (const f of findings ?? []) (g[f.category] ??= []).push(f);
  return g;
}

/** Distinct case ids touched by a set of findings. */
export function distinctCases(findings: Finding[] | undefined): number {
  return new Set((findings ?? []).map((f) => f.case_id)).size;
}

/** Exact total for one category, from the (uncapped) module summary. */
export function catTotal(summary: ModuleSummary | undefined, category: string): number {
  return summary?.by_category[category] ?? 0;
}

/** Sum of a category's non-`info` severities — i.e. the noteworthy ones
 *  (suspicious DNS, risky transfers, hunting-plugin hits). */
export function catNonInfo(summary: ModuleSummary | undefined, category: string): number {
  const sev = summary?.severity_by_category[category] ?? {};
  return Object.entries(sev).reduce((n, [k, v]) => n + (k === "info" ? 0 : v ?? 0), 0);
}
