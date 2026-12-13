import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
}

const KEY = ["tokens"] as const;

/** Personal access tokens for the judgetrust command-line tool and CI. Shown once; only a hash is kept. */
export function ApiTokensCard() {
  const qc = useQueryClient();
  const { data: tokens } = useQuery({ queryKey: KEY, queryFn: () => api.get<ApiToken[]>("/api/tokens") });
  const [name, setName] = useState("CI");
  const [days, setDays] = useState("90");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api.post<ApiToken & { token: string }>("/api/tokens", {
        name,
        expires_in_days: days === "never" ? null : Number(days),
      }),
    onSuccess: (t) => {
      setFresh(t.token);
      setCopied(false);
      qc.invalidateQueries({ queryKey: KEY });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/tokens/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-4 text-accent-text" aria-hidden="true" /> API tokens
        </CardTitle>
        <CardDescription>
          For scripts and CI pipelines, with the judgetrust command-line tool. A token acts as you, so keep it secret.
          JudgeTrust only stores a fingerprint of it, so it's shown once.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <label className="grid gap-1">
            <span className="text-xs text-fg-muted">Token name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="h-9 w-48" required />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-fg-muted">Expires</span>
            <select
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-3"
            >
              <option value="30">in 30 days</option>
              <option value="90">in 90 days</option>
              <option value="365">in a year</option>
              <option value="never">never</option>
            </select>
          </label>
          <Button type="submit" size="sm" disabled={create.isPending || !name.trim()}>
            Create token
          </Button>
        </form>
        {create.isError && <p className="text-error">{(create.error as Error).message}</p>}
        {fresh && (
          <div className="rounded-xl border border-accent/50 bg-accent/10 p-3" role="status">
            <p className="font-medium">Copy your token now. It won't be shown again.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-bg/70 px-2.5 py-1.5 font-mono text-xs">{fresh}</code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(fresh).then(
                    () => setCopied(true),
                    () => undefined,
                  );
                }}
              >
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        {tokens && tokens.length > 0 ? (
          <ul className="divide-y divide-border">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="font-medium">{t.name}</span>
                <code className="font-mono text-xs text-fg-muted">{t.prefix}…</code>
                <span className="text-xs text-fg-muted">
                  {t.last_used_at ? `last used ${formatDateTime(t.last_used_at)}` : "never used"} ·{" "}
                  {t.expires_at ? `expires ${formatDateTime(t.expires_at)}` : "no expiry"}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => revoke.mutate(t.id)}
                  disabled={revoke.isPending}
                >
                  <Trash2 /> Revoke{" "}
                  <span className="sr-only">{t.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-fg-muted">No tokens yet.</p>
        )}
      </CardContent>
    </Card>
  );
}
