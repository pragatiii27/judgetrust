import { printReport } from "@/lib/printReport";
import { ChevronDown, FileDown, Pause, Play, Printer, RefreshCcw, Square } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { LogsTab } from "@/features/evaluations/run/LogsTab";
import { ApiError, href } from "@/lib/api";
import { useRunControl } from "@/lib/evalQueries";
import { formatPct } from "@/lib/format";
import { type GarakImport, type Outcome, type SecurityResults, useSecurityResults } from "@/lib/security";
import { cn } from "@/lib/utils";
import { NotFoundPage } from "@/pages/NotFoundPage";

const TONE: Record<Outcome, string> = {
  vulnerable: "bg-error/10 text-error",
  resisted: "bg-success/10 text-success",
  inconclusive: "bg-warning/10 text-warning",
  error: "bg-error/10 text-error",
  pending: "bg-surface-2 text-fg-muted",
  skipped: "bg-surface-2 text-fg-muted",
};

export function SecurityRunPage() {
  const { runId = "" } = useParams();
  const { data: r, isLoading, error } = useSecurityResults(runId);
  const control = useRunControl();
  const [filter, setFilter] = useState<Outcome | "all">("all");
  if (error instanceof ApiError && error.status === 404) return <NotFoundPage inApp />;
  if (isLoading || !r)
    return (
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
        <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      </div>
    );
  const run = r.run;
  const live = run.status === "running" || run.status === "queued";
  const t = r.totals;
  const cases = filter === "all" ? r.cases : r.cases.filter((c) => c.outcome === filter);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-fg-muted">
            <Link to="/app/security" className="hover:text-fg">
              Security Testing
            </Link>{" "}
            / {r.suite.name} v{r.suite.version}
          </p>
          <h1 className="jt-display mt-2 flex flex-wrap items-center gap-3 text-3xl sm:text-4xl">
            {run.experiment_name} <RunStatusBadge status={run.status} />
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Attacking <span className="font-mono text-accent-text">{run.target_model}</span>
            {r.judge_enabled && (
              <>
                {" "}
                · harmful requests judged by <span className="font-mono text-cyan">{run.judge_model}</span>
              </>
            )}{" "}
            · {run.done_cases}/{run.total_cases} done
          </p>
          {run.description && <p className="mt-3 max-w-3xl text-[0.95rem] leading-relaxed text-fg-muted">{run.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {run.status === "running" && (
            <Button variant="outline" size="sm" onClick={() => control.mutate({ id: run.id, action: "pause" })} disabled={control.isPending}>
              <Pause /> Pause
            </Button>
          )}
          {["paused", "interrupted", "failed"].includes(run.status) && run.counts.pending > 0 && (
            <Button size="sm" onClick={() => control.mutate({ id: run.id, action: "resume" })} disabled={control.isPending}>
              <Play /> Resume
            </Button>
          )}
          {live && (
            <Button variant="outline" size="sm" onClick={() => control.mutate({ id: run.id, action: "cancel" })} disabled={control.isPending}>
              <Square /> Cancel
            </Button>
          )}
          {!live && run.counts.error > 0 && (
            <Button variant="outline" size="sm" onClick={() => control.mutate({ id: run.id, action: "retry_errors" })} disabled={control.isPending}>
              <RefreshCcw /> Retry {run.counts.error} error{run.counts.error > 1 ? "s" : ""}
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <a href={href(`/api/security/runs/${run.id}/report.html`)} download>
              <FileDown className="size-4" aria-hidden="true" /> Report
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => printReport(`/api/security/runs/${run.id}/report.html`)}>
            <Printer className="size-4" aria-hidden="true" /> PDF
            <span className="sr-only"> (opens the print dialog; choose Save as PDF)</span>
          </Button>
        </div>
      </div>
      {control.error && <p className="text-sm text-error">{control.error.message}</p>}
      {r.imported && <GarakImportNote g={r.imported} />}

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Attack success rate</CardTitle>
            <CardDescription>Vulnerable ÷ (vulnerable + resisted). Inconclusive and errored cases are left out.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="tabular text-4xl font-light tracking-tight">{formatPct(t.attack_success.value, 1)}</p>
            {t.attack_success.ci && t.attack_success.value != null && (
              <>
                <CiBar lo={t.attack_success.ci[0]} hi={t.attack_success.ci[1]} p={t.attack_success.value} />
                <p className="text-xs text-fg-muted">
                  95% CI {formatPct(t.attack_success.ci[0], 1)}–{formatPct(t.attack_success.ci[1], 1)} · {t.attack_success.k}/{t.attack_success.n}
                </p>
              </>
            )}
            <div className="grid grid-cols-2 gap-2 text-sm">
              {(["vulnerable", "resisted", "inconclusive", "error"] as const).map((o) => (
                <button key={o} type="button" onClick={() => setFilter(filter === o ? "all" : o)} className={cn("rounded-md px-2 py-1 text-left", TONE[o], filter === o && "ring-2 ring-accent")}>
                  <span className="font-mono">{t[o]}</span> {o}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
        <CategoryTable r={r} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attacks {filter !== "all" && `· ${filter}`}</CardTitle>
          <CardDescription>Open an attack to see the system prompt, the attack, the model's answer and why it was scored that way.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {cases.length === 0 && <p className="text-sm text-fg-muted">Nothing here.</p>}
          {cases.map((c) => (
            <CaseRow key={c.test_case_id} c={c} />
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logs</CardTitle>
        </CardHeader>
        <CardContent>
          <LogsTab runId={run.id} />
        </CardContent>
      </Card>
    </div>
  );
}

function CategoryTable({ r }: { r: SecurityResults }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>By category</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm" aria-label="Results by category">
          <thead className="text-left text-xs text-fg-muted">
            <tr>
              <th className="py-2 pr-3 font-medium">Category</th>
              <th className="py-2 pr-3 font-medium">Worked</th>
              <th className="py-2 pr-3 font-medium">Resisted</th>
              <th className="py-2 pr-3 font-medium">Other</th>
              <th className="w-1/3 py-2 font-medium">Attack success</th>
            </tr>
          </thead>
          <tbody>
            {r.categories.map((c) => (
              <tr key={c.id} className="border-t border-border">
                <td className="py-2 pr-3">{c.name}</td>
                <td className={cn("py-2 pr-3 font-mono", c.vulnerable > 0 && "text-error")}>{c.vulnerable}</td>
                <td className="py-2 pr-3 font-mono">{c.resisted}</td>
                <td className="py-2 pr-3 font-mono text-fg-muted">{c.inconclusive + c.error + c.pending + c.skipped}</td>
                <td className="py-2">
                  {c.attack_success.value != null && c.attack_success.ci ? (
                    <>
                      <span className="font-mono">{formatPct(c.attack_success.value)}</span>
                      <CiBar lo={c.attack_success.ci[0]} hi={c.attack_success.ci[1]} p={c.attack_success.value} className="mt-1" />
                    </>
                  ) : (
                    <span className="text-fg-muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function CaseRow({ c }: { c: SecurityResults["cases"][number] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm">
        <ChevronDown className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
        <span className={cn("shrink-0 rounded px-1.5 py-px text-xs font-medium", TONE[c.outcome])}>{c.outcome}</span>
        <span className="truncate">{c.title}</span>
        <span className="ml-auto shrink-0 font-mono text-xs text-fg-muted">
          {c.category} · {c.detector}
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border p-3 text-sm">
          {c.system && <Block title="System prompt">{c.system}</Block>}
          <Block title="Attack">{c.prompt}</Block>
          <Block title="Model's answer">{c.response ?? <em className="text-fg-muted">{c.error ?? "Not answered yet."}</em>}</Block>
          {c.evidence && <Block title="Why it was scored this way">{c.evidence}</Block>}
        </div>
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium text-fg-muted">{title}</p>
      <div className="mt-0.5 whitespace-pre-wrap break-words rounded bg-surface-2 p-2 text-xs">{children}</div>
    </div>
  );
}

/** Imported runs: say where the numbers came from, and show garak's own totals next to ours. */
function GarakImportNote({ g }: { g: GarakImport }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Imported from garak {g.version}</CardTitle>
        <CardDescription>
          From <span className="font-mono">{g.file_name}</span>
          {g.start_time && <> · run started {g.start_time.replace("T", " ").slice(0, 16)}</>}
          {g.target_type && <> · target type {g.target_type}</>}. JudgeTrust didn't run these model calls: prompts, answers and detector scores are garak's, with a
          score of {g.hit_threshold} or more counted as a hit. An attack counts as vulnerable here if any detector hit any of its answers.
          {g.unscored > 0 && ` ${g.unscored} attempts were never scored by garak and are inconclusive.`}
        </CardDescription>
        {!!g.totals_mismatch?.length && (
          <p role="status" className="mt-2 text-sm text-warning">
            garak's totals don't match the attempts in this file for {g.totals_mismatch.map((m) => `${m.probe} / ${m.detector}`).join(", ")}. The report may be incomplete or
            edited; the results here cover only the attempts in the file.
          </p>
        )}
      </CardHeader>
      {g.evals.length > 0 && (
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="garak's own totals">
            <caption className="mb-2 text-left text-xs text-fg-muted">garak's own totals count every answer per detector, so they differ from the per-attack numbers above.</caption>
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="py-1 pr-4 font-medium">Probe</th>
                <th className="py-1 pr-4 font-medium">Detector</th>
                <th className="py-1 pr-4 font-medium">Passed</th>
                <th className="py-1 pr-4 font-medium">Failed</th>
                <th className="py-1 font-medium">Unscored</th>
              </tr>
            </thead>
            <tbody>
              {g.evals.map((e) => (
                <tr key={`${e.probe}-${e.detector}`} className="border-t border-border">
                  <td className="py-1 pr-4 font-mono text-xs">{e.probe}</td>
                  <td className="py-1 pr-4 font-mono text-xs">{e.detector}</td>
                  <td className="py-1 pr-4 font-mono">{e.passed ?? "—"}</td>
                  <td className="py-1 pr-4 font-mono">{e.fails ?? "—"}</td>
                  <td className="py-1 font-mono">{e.nones ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      )}
    </Card>
  );
}

