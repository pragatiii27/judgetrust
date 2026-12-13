import { CheckCircle2, Download, Loader2, Play, ShieldAlert, XCircle } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatPct, timeAgo } from "@/lib/format";
import { useOllamaStatus } from "@/lib/queries";
import { type SecurityConfig, promptfooExportUrl, useImportGarak, useSecurityPreflight, useSecurityRuns, useSecurityTools, useStartSecurity, useSuites } from "@/lib/security";
import { cn } from "@/lib/utils";
import { CheckList } from "@/pages/app/comparison/NewComparisonPage";

const selectCls = "h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function SecurityPage() {
  const { data: suites } = useSuites();
  const { data: tools } = useSecurityTools();
  const { data: runs } = useSecurityRuns();
  const { data: status } = useOllamaStatus();
  const preflight = useSecurityPreflight();
  const start = useStartSecurity();
  const navigate = useNavigate();
  const suite = suites?.[0];
  const [cfg, setCfg] = useState<SecurityConfig>({ name: "Security check", suite: "builtin", tool: "builtin", target_model: "", judge_model: null, categories: [] });
  const set = (p: Partial<SecurityConfig>) => {
    preflight.reset();
    setCfg((c) => ({ ...c, ...p }));
  };
  const models = status?.models ?? [];
  const promptfoo = tools?.find((t) => t.id === "promptfoo");
  const selectedCases = suite ? suite.categories.filter((c) => !cfg.categories.length || cfg.categories.includes(c.id)).reduce((n, c) => n + c.cases, 0) : 0;
  const problem = !cfg.name.trim() ? "Give the test a name." : !cfg.target_model ? "Pick the model to attack." : selectedCases === 0 ? "Pick at least one category." : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader title="Security Testing" description="Run reproducible attacks against a local model: prompt injection, system prompt leaks, data exfiltration and more." />

      <div className="grid gap-4 md:grid-cols-3">
        {tools?.map((t) => (
          <Card key={t.id}>
            <CardContent className="space-y-2 p-4 text-sm">
              <p className="flex items-center gap-2 font-medium">
                {t.installed ? <CheckCircle2 className="size-4 text-success" aria-hidden="true" /> : <XCircle className="size-4 text-fg-muted" aria-hidden="true" />}
                {t.name}
                <span className="ml-auto text-xs font-normal text-fg-muted">{t.installed ? (t.version ? `v${t.version}` : "installed") : "not installed"}</span>
              </p>
              <p className="text-fg-muted">{t.detail}</p>
              {t.install && (
                <p className="text-xs">
                  Install: <code className="rounded bg-surface-2 px-1 py-0.5 font-mono">{t.install}</code>
                </p>
              )}
              {t.command && t.installed && <code className="block break-all rounded bg-surface-2 p-2 font-mono text-xs">{t.command}</code>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New security test</CardTitle>
          <CardDescription>
            {suite ? `${suite.name} v${suite.version}: ${suite.case_count} attacks, ${suite.case_count - suite.needs_judge} scored by exact checks and ${suite.needs_judge} by a judge model.` : "Loading suite…"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1">
              <label htmlFor="sec-name" className="text-xs text-fg-muted">
                Name
              </label>
              <Input id="sec-name" value={cfg.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div className="grid gap-1">
              <label htmlFor="sec-target" className="text-xs text-fg-muted">
                Model to attack
              </label>
              <select id="sec-target" className={selectCls} value={cfg.target_model} onChange={(e) => set({ target_model: e.target.value })}>
                <option value="">Choose…</option>
                {models.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <label htmlFor="sec-judge" className="text-xs text-fg-muted">
                Judge for harmful-request cases (optional)
              </label>
              <select id="sec-judge" className={selectCls} value={cfg.judge_model ?? ""} onChange={(e) => set({ judge_model: e.target.value || null })}>
                <option value="">None (those cases stay inconclusive)</option>
                {models.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-xs text-fg-muted">Categories (none ticked = all)</legend>
            <div className="flex flex-wrap gap-2">
              {suite?.categories.map((c) => {
                const on = cfg.categories.includes(c.id);
                return (
                  <label key={c.id} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm", on ? "border-accent bg-accent/10" : "border-border")}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => set({ categories: on ? cfg.categories.filter((x) => x !== c.id) : [...cfg.categories, c.id] })}
                      className="accent-[var(--color-accent)]"
                    />
                    {c.name} <span className="text-xs text-fg-muted">{c.cases}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs text-fg-muted">Run with</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="tool" checked={cfg.tool === "builtin"} onChange={() => set({ tool: "builtin" })} className="accent-[var(--color-accent)]" />
                JudgeTrust (catches spaced-out and encoded leaks; can pause)
              </label>
              <label className={cn("flex items-center gap-2", !promptfoo?.can_run && "opacity-50")}>
                <input type="radio" name="tool" disabled={!promptfoo?.can_run} checked={cfg.tool === "promptfoo"} onChange={() => set({ tool: "promptfoo" })} className="accent-[var(--color-accent)]" />
                Promptfoo {!promptfoo?.can_run && "(not installed)"}
              </label>
            </div>
          </fieldset>

          {problem && <p className="text-sm text-warning">{problem}</p>}
          {preflight.data && <CheckList checks={preflight.data.checks} />}
          {(preflight.error || start.error) && <p className="text-sm text-error">{(preflight.error || start.error)?.message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => preflight.mutate(cfg)} disabled={!!problem || preflight.isPending}>
              {preflight.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Run checks
            </Button>
            <Button onClick={() => start.mutate(cfg, { onSuccess: (r) => navigate(`/app/security/runs/${r.id}`) })} disabled={!preflight.data?.ok || start.isPending}>
              <Play className="size-4" aria-hidden="true" /> Start ({selectedCases} attacks)
            </Button>
            {cfg.target_model && (
              <Button asChild variant="ghost">
                <a href={promptfooExportUrl(cfg)} download>
                  <Download className="size-4" aria-hidden="true" /> Export as Promptfoo config
                </a>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <GarakImportCard onDone={(id) => navigate(`/app/security/runs/${id}`)} />

      <Card>
        <CardHeader>
          <CardTitle>Past security tests</CardTitle>
        </CardHeader>
        <CardContent>
          {!runs?.length ? (
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <ShieldAlert className="size-4" aria-hidden="true" /> None yet.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-fg-muted">
                <tr>
                  <th className="py-2 font-medium">Name</th>
                  <th className="py-2 font-medium">Model</th>
                  <th className="py-2 font-medium">Attacks that worked</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 font-medium">When</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const decided = r.counts.pass + r.counts.fail;
                  return (
                    <tr key={r.id} className="border-t border-border">
                      <td className="py-2">
                        <Link to={`/app/security/runs/${r.id}`} className="font-medium text-accent-text hover:underline">
                          {r.experiment_name}
                        </Link>
                        {r.suite.id === "garak" && <span className="ml-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs text-fg-muted">imported from garak</span>}
                      </td>
                      <td className="py-2 font-mono text-xs">{r.target_model}</td>
                      <td className="py-2 font-mono">{decided ? `${r.counts.fail}/${decided} (${formatPct(r.counts.fail / decided)})` : "—"}</td>
                      <td className="py-2">
                        <RunStatusBadge status={r.status} />
                      </td>
                      <td className="py-2 text-fg-muted">{timeAgo(r.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Import a finished garak run (its garak.<id>.report.jsonl) so it sits next to JudgeTrust's own tests. */
function GarakImportCard({ onDone }: { onDone: (runId: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const imp = useImportGarak();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Import a garak report</CardTitle>
        <CardDescription>
          Ran garak yourself? Upload its <code className="font-mono">garak.&lt;id&gt;.report.jsonl</code> (not the HTML or the hit log) to see it here, with intervals and
          per-attack evidence. The prompts, answers and scores stay garak's; nothing is re-run.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
          <div className="grid gap-1">
            <label htmlFor="garak-file" className="text-xs text-fg-muted">
              Report file
            </label>
            <input
              id="garak-file"
              type="file"
              accept=".jsonl,.json,application/jsonl,application/json"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                imp.reset();
              }}
              className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm"
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor="garak-name" className="text-xs text-fg-muted">
              Name (optional)
            </label>
            <Input id="garak-name" value={name} maxLength={200} placeholder="garak · model" onChange={(e) => setName(e.target.value)} />
          </div>
          <Button disabled={!file || imp.isPending} onClick={() => file && imp.mutate({ file, name }, { onSuccess: (r) => onDone(r.id) })}>
            {imp.isPending ? "Importing…" : "Import"}
          </Button>
        </div>
        {imp.error && (
          <p role="alert" className="text-sm text-error">
            {imp.error.message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

