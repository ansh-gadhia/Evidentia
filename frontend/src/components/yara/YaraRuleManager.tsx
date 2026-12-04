import { CheckCircle2, Loader2, ScanSearch, Trash2, Upload, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { api, problemMessage } from "@/api/client";
import { useCreateYaraRule, useDeleteYaraRule, useYaraRules } from "@/api/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Textarea } from "@/components/ui/input";
import type { CustomRule } from "@/types/api";

const SAMPLE = `rule My_Rule
{
    meta:
        description = "describe what this detects"
        severity = "medium"
    strings:
        $a = "suspicious-string" nocase
    condition:
        $a
}`;

export function YaraRuleManager({ caseId }: { caseId?: string }) {
  const { data: rules } = useYaraRules(caseId);
  const createRule = useCreateYaraRule();
  const deleteRule = useDeleteYaraRule();
  const [name, setName] = useState("");
  const [source, setSource] = useState(SAMPLE);
  const [validation, setValidation] = useState<{ valid: boolean; error?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomRule | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onImport = async (file: File) => {
    setError(null);
    try {
      const text = await file.text();
      const ruleName = file.name.replace(/\.(ya?ra?|txt)$/i, "").slice(0, 128) || file.name.slice(0, 128);
      createRule.mutate(
        { name: ruleName, source: text, description: `Imported from ${file.name}`, case_id: caseId },
        { onError: (e) => setError(problemMessage(e)) },
      );
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  const validate = async () => {
    setError(null);
    try {
      const resp = await api.post("/yara/rules/validate", { source });
      setValidation(resp.data);
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  const save = () => {
    setError(null);
    createRule.mutate(
      { name, source, case_id: caseId },
      {
        onSuccess: () => {
          setName("");
          setValidation(null);
        },
        onError: (e) => setError(problemMessage(e)),
      },
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ScanSearch className="h-4 w-4 text-primary" />
            {caseId ? "Case-scoped" : "Global"} custom YARA rules
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            type="text"
            placeholder="Rule name"
            aria-label="Rule name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setValidation(null);
            }}
            rows={10}
            spellCheck={false}
            aria-label="Rule source"
            className="font-mono text-xs"
          />
          {validation && (
            <p className={`text-sm ${validation.valid ? "text-severity-low" : "text-destructive"}`}>
              {validation.valid ? "Rule compiles cleanly." : `Invalid: ${validation.error}`}
            </p>
          )}
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={validate}>
              Validate
            </Button>
            <Button onClick={save} disabled={!name || createRule.isPending}>
              Save rule
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".yar,.yara,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImport(f);
                e.target.value = "";
              }}
            />
            <Button
              variant="outline"
              className="ml-auto"
              onClick={() => fileRef.current?.click()}
              disabled={createRule.isPending}
              title="Import a .yar/.yara ruleset file (e.g. YARA-Forge) — every rule in it is added at once"
            >
              {createRule.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Import ruleset (.yar)
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Paste a single rule above, or import a whole ruleset file (e.g.{" "}
            <span className="font-mono">YARA-Forge</span>). {caseId ? "Case" : "Global"} rules run on
            every YARA scan and on malware analysis.
          </p>
        </CardContent>
      </Card>

      <Card>
        <div className="divide-y divide-border/50">
          {rules?.length === 0 && (
            <EmptyState
              icon={ScanSearch}
              title="No custom rules yet"
              hint="Write a rule above, validate it, and it will run alongside the built-in library on every YARA scan."
            />
          )}
          {rules?.map((r) => (
            <div key={r.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <div>
                <div className="font-medium">{r.name}</div>
                {r.description && <div className="text-xs text-muted-foreground">{r.description}</div>}
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{r.case_id ? "case" : "global"}</Badge>
                {r.enabled ? (
                  <CheckCircle2 className="h-4 w-4 text-severity-low" />
                ) : (
                  <XCircle className="h-4 w-4 text-muted-foreground" />
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setPendingDelete(r)}
                  aria-label="Delete rule"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete rule "${pendingDelete?.name}"?`}
        description="The rule stops applying to future YARA scans. Existing findings are kept."
        isPending={deleteRule.isPending}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) deleteRule.mutate(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
