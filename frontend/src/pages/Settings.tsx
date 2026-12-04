import { KeyRound, Loader2, Plus, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { problemMessage } from "@/api/client";
import { useAddIntegrationKey, useIntegrations, useRemoveIntegrationKey } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useAuth } from "@/lib/auth";
import type { IntegrationProvider, KeyInfo } from "@/types/api";

function KeyList({
  provider,
  keys,
  isAdmin,
  hint,
}: {
  provider: IntegrationProvider;
  keys: KeyInfo[];
  isAdmin: boolean;
  hint: ReactNode;
}) {
  const add = useAddIntegrationKey(provider);
  const remove = useRemoveIntegrationKey(provider);
  const [alias, setAlias] = useState("");
  const [key, setKey] = useState("");

  const submit = () => {
    if (!key.trim()) return;
    add.mutate(
      { alias: alias.trim(), key: key.trim() },
      {
        onSuccess: () => {
          setAlias("");
          setKey("");
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{hint}</p>

      {keys.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No keys yet"
          hint="Add a key below to enable this source on malware scans."
        />
      ) : (
        <div className="divide-y divide-border/50 overflow-hidden rounded-lg border border-border/60">
          {keys.map((k) => (
            <div key={k.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{k.alias}</div>
                <div className="font-mono text-xs text-muted-foreground">{k.hint}</div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${k.alias}`}
                disabled={!isAdmin || remove.isPending}
                onClick={() => remove.mutate(k.id)}
              >
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {isAdmin ? (
        <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="Alias (e.g. Free key #1)"
              aria-label="Key alias"
              className="w-44"
            />
            <Input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="API key"
              aria-label="API key"
              className="w-full max-w-xs flex-1 font-mono"
            />
            <Button onClick={submit} disabled={!key.trim() || add.isPending}>
              {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add key
            </Button>
          </div>
          {add.isError && <p className="text-xs text-destructive">{problemMessage(add.error)}</p>}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Only an administrator can manage integration keys.
        </p>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { data: integ, isLoading } = useIntegrations();
  const user = useAuth((s) => s.user);
  const isAdmin = Boolean(user?.is_superuser || user?.roles?.some((r) => r.name === "admin"));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={SlidersHorizontal}
        eyebrow="Configuration"
        title="Settings"
        description="Hash-reputation integrations for the malware module. Add multiple keys per source — the scanner rotates through them to beat per-key rate limits. Only a file's SHA-256 is ever sent; keys are stored server-side and never returned to the browser."
      />

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-primary" /> VirusTotal API keys
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : (
            <KeyList
              provider="virustotal"
              keys={integ?.virustotal_keys ?? []}
              isAdmin={isAdmin}
              hint={
                <>
                  Strongest verdict signal — a known-malicious hash drives the score to{" "}
                  <span className="text-severity-high">malicious</span>. Get a free key at{" "}
                  <a
                    href="https://www.virustotal.com/gui/my-apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline"
                  >
                    virustotal.com
                  </a>
                  .
                </>
              }
            />
          )}
        </CardContent>
      </Card>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" /> MalwareBazaar (abuse.ch) Auth-Keys
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : (
            <KeyList
              provider="malwarebazaar"
              keys={integ?.malwarebazaar_keys ?? []}
              isAdmin={isAdmin}
              hint={
                <>
                  abuse.ch now requires a free Auth-Key. Register and create one at{" "}
                  <a
                    href="https://auth.abuse.ch/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline"
                  >
                    auth.abuse.ch
                  </a>
                  . Add several to rotate past the rate limit.
                </>
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
