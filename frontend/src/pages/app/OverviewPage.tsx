import { CheckCircle2, Circle, CircleAlert, Database, FlaskConical, GitCompareArrows, Loader2, Plus, Scale } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { useAllRuns, useInstallSamples, useOverviewStats } from "@/lib/evalQueries";
import { formatPct, timeAgo } from "@/lib/format";
import { useScopes } from "@/lib/reliability";
import { useMe, useOllamaStatus } from "@/lib/queries";
import type { OverviewStats, RunSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { HeroLight } from "@/components/visual/HeroLight";
import { ExampleDataPanel } from "@/features/demo/ExampleDataPanel";
import { SystemNetworkCard } from "./SystemNetworkCard";
import { Tilt } from "@/components/visual/Tilt";

type StepState = "done" | "todo" | "blocked" | "loading";

function Step({ state, title, children }: { state: StepState; title: string; children?: React.ReactNode }) {
  const Icon = { done: CheckCircle2, todo: Circle, blocked: CircleAlert, loading: Loader2 }[state];
  return (
    <li className="flex gap-3 py-3">
      <Icon
        className={cn(
          "mt-0.5 size-5 shrink-0",
          state === "done" && "text-success",
          state === "todo" && "text-fg-muted",
          state === "blocked" && "text-warning",
          state === "loading" && "animate-spin text-fg-muted",
        )}
        aria-hidden="true"
      />
      <div>
        <p className="text-sm font-medium">
          {title} <span className="sr-only">({state})</span>
        </p>
        {children && <div className="mt-0.5 text-sm text-fg-muted">{children}</div>}
      </div>
    </li>
  );
}

function Stat({ label, value, hint, to, muted }: { label: string; value: React.ReactNode; hint: string; to?: string; muted?: boolean }) {
  const body = (
    <>
      <p className="text-xs text-fg-muted">{label}</p>
      <p className={cn("tabular mt-2 text-3xl font-light tracking-tight", muted && "text-lg text-fg-muted")}>{value}</p>
    </>
  );
  return (
    <Tilt className="rounded-xl" max={8}>
    <Tooltip content={<span className="block max-w-60">{hint}</span>} side="bottom">
      {to ? (
        <Link to={to} className="block rounded-xl border border-border bg-surface p-5 transition-colors hover:border-accent/50">
          {body}
        </Link>
      ) : (
        <div tabIndex={0} className="rounded-xl border border-border bg-surface p-5">
          {body}
        </div>
      )}
    </Tooltip>
    </Tilt>
  );
}

export function OverviewPage() {
  const { data: user } = useMe();
  const { data: stats } = useOverviewStats();
  const hasRuns = !!stats && Object.values(stats.runs_by_status).some(Boolean);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      {/* Always-dark welcome band with the interactive light behind it. */}
      <div className="dark relative isolate mb-6 overflow-hidden rounded-[1.75rem] border border-border bg-bg px-6 pt-9 text-fg sm:px-9">
        <HeroLight layout="banner" className="-z-10" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-2/3 bg-gradient-to-r from-bg via-bg/70 to-transparent" />
        <div className="pointer-events-none [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
      <PageHeader
        title={`Welcome, ${user?.display_name ?? ""}`}
        description="The real state of your workspace. Every number links to the records behind it."
        actions={
          <Button asChild>
            <Link to="/app/evaluations/new">
              <Plus /> New evaluation
            </Link>
          </Button>
        }
      />
        </div>
      </div>
      {stats && <ExampleDataPanel hasRuns={hasRuns} />}
      {stats && <Summary stats={stats} />}
      <div className="mt-6 grid gap-6 *:min-w-0 lg:grid-cols-[1fr_minmax(0,24rem)]">
        <SystemNetworkCard />
        {hasRuns ? <RecentActivity stats={stats!} /> : <GettingStarted stats={stats} />}
      </div>
      {hasRuns && <Analytics stats={stats!} />}
      <QuickActions />
    </div>
  );
}

function Summary({ stats }: { stats: OverviewStats }) {
  const r = stats.runs_by_status;
  const review = (stats.cases_by_verdict.indeterminate ?? 0) + (stats.cases_by_verdict.error ?? 0);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label="Experiments" value={stats.experiments} hint="Evaluation experiments in this workspace." to="/app/evaluations" />
      <Stat label="Completed runs" value={r.completed ?? 0} hint="Runs that finished every case." to="/app/evaluations?status=completed" />
      <Stat label="Failed runs" value={r.failed ?? 0} hint="Runs stopped by an error, such as Ollama becoming unreachable. Their saved cases are kept." to="/app/evaluations?status=failed" />
      <Stat label="Cases processed" value={stats.cases_processed} hint="Test cases with a final verdict (pass, fail, indeterminate, error or skipped)." to="/app/history" />
      <HumanLabelsStat />
      <Stat label="Need review" value={review} hint="Cases whose verdict is indeterminate (judge output unparseable) or error (a model call failed)." to="/app/history" />
    </div>
  );
}

/** Human labels entered so far. Agreement itself is per judge, in the Reliability Lab: never pooled here. */
function HumanLabelsStat() {
  const { data, isError } = useScopes();
  const n = data?.reduce((sum, s) => sum + s.labeled, 0);
  return (
    <Stat
      label="Human labels"
      value={isError ? "—" : n === undefined ? "…" : n === 0 ? "None yet" : n}
      muted={!n}
      hint="Cases you labelled blind. Judge–human agreement is shown per judge in the Judge Reliability Lab, never pooled or estimated."
      to="/app/reliability"
    />
  );
}

function GettingStarted({ stats }: { stats?: OverviewStats }) {
  const { data: ollama, isLoading } = useOllamaStatus();
  const install = useInstallSamples();
  const ollamaState: StepState = isLoading ? "loading" : ollama?.reachable ? "done" : "blocked";
  const modelCount = ollama?.models.length ?? 0;
  const modelState: StepState = isLoading ? "loading" : !ollama?.reachable ? "todo" : modelCount >= 1 ? "done" : "blocked";
  const hasData = (stats?.datasets ?? 0) > 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Getting started</CardTitle>
        <CardDescription>Each step is checked live. Nothing is assumed.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="divide-y divide-border">
          <Step state="done" title="Create your local account" />
          <Step state={ollamaState} title="Connect to Ollama">
            {ollama?.reachable ? `Connected to ${ollama.url} (version ${ollama.version}).` : (ollama?.error ?? "Checking the local Ollama server…")}
          </Step>
          <Step state={modelState} title="Install at least one model">
            {modelCount > 0 ? (
              `${modelCount} model${modelCount === 1 ? "" : "s"} installed.`
            ) : (
              <>
                For example, run <code className="font-mono">ollama pull qwen2.5:1.5b</code>. See{" "}
                <Link to="/app/settings" className="text-accent-text hover:underline">
                  Settings
                </Link>
                .
              </>
            )}
          </Step>
          <Step state={hasData ? "done" : "todo"} title="Add a dataset">
            {hasData ? (
              `${stats!.datasets} available.`
            ) : (
              <Button variant="outline" size="sm" className="mt-1" onClick={() => install.mutate()} disabled={install.isPending}>
                <Database /> Add the sample datasets
              </Button>
            )}
          </Step>
          <Step state="todo" title="Run your first evaluation">
            <Link to="/app/evaluations/new" className="text-accent-text hover:underline">
              Open the wizard →
            </Link>
          </Step>
        </ol>
      </CardContent>
    </Card>
  );
}

function RecentActivity({ stats }: { stats: OverviewStats }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {stats.recent_runs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Link to={`/app/runs/${r.id}`} className="block truncate text-sm font-medium hover:text-accent-text">
                  {r.experiment_name} <span className="font-normal text-fg-muted">#{r.run_number}</span>
                </Link>
                <span className="text-xs text-fg-muted">{timeAgo(r.finished_at ?? r.created_at)}</span>
              </div>
              <RunStatusBadge status={r.status} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Analytics({ stats }: { stats: OverviewStats }) {
  const { data } = useAllRuns({ page: 1, q: "" });
  const navigate = useNavigate();
  const done = (data?.items ?? []).filter((r) => r.counts.pass + r.counts.fail > 0).reverse();
  const verdicts = (["pass", "fail", "indeterminate", "error", "skipped"] as const).map((k) => [k, stats.cases_by_verdict[k] ?? 0] as const);
  const total = verdicts.reduce((a, [, n]) => a + n, 0) || 1;
  const color = { pass: "bg-success", fail: "bg-error", indeterminate: "bg-warning", error: "bg-error/50", skipped: "bg-fg-muted/40" };
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Pass rate by run</CardTitle>
          <CardDescription>Last {done.length} runs with determinate verdicts, oldest to newest. Judge verdicts, not yet human-verified.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex h-36 items-end gap-1.5" role="group" aria-label="Pass rate per run">
            {done.map((r: RunSummary) => {
              const n = r.counts.pass + r.counts.fail;
              const p = r.counts.pass / n;
              return (
                <Tooltip key={r.id} side="top" content={`${r.experiment_name} #${r.run_number}: ${formatPct(p)} of ${n} determinate cases`}>
                  <button
                    type="button"
                    aria-label={`${r.experiment_name} run ${r.run_number}: ${formatPct(p)}`}
                    onClick={() => navigate(`/app/runs/${r.id}`)}
                    className="flex h-full flex-1 flex-col justify-end"
                  >
                    <span className="block w-full rounded-t-md bg-accent/70 transition-colors hover:bg-accent" style={{ height: `${Math.max(2, p * 100)}%` }} />
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Case outcomes</CardTitle>
          <CardDescription>All {stats.cases_processed} processed cases across runs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {verdicts.map(([k, n]) => (
            <div key={k} className="flex items-center gap-3 text-sm">
              <span className="w-28 capitalize text-fg-muted">{k}</span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <div className={cn("h-full", color[k])} style={{ width: `${(n / total) * 100}%` }} />
              </div>
              <span className="w-12 text-right font-mono text-xs">{n}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function QuickActions() {
  const items = [
    { to: "/app/evaluations/new", icon: FlaskConical, label: "New evaluation", text: "Configure and run an experiment." },
    { to: "/app/settings", icon: Database, label: "Import dataset", text: "Upload CSV or JSON in Settings." },
    { to: "/app/reliability", icon: Scale, label: "Judge Reliability Lab", text: "Label cases blind and check the judge." },
    { to: "/app/comparison", icon: GitCompareArrows, label: "Compare models", text: "Same dataset, same judge, side by side." },
  ];
  return (
    <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((i) => (
        <Tilt key={i.to} className="rounded-xl" max={8}>
        <Link to={i.to} className="flex h-full gap-3 rounded-xl border border-border bg-surface p-5 transition-colors hover:border-accent/50">
          <i.icon className="size-5 shrink-0 text-accent-text" aria-hidden="true" />
          <span>
            <span className="block text-sm font-medium">{i.label}</span>
            <span className="block text-xs text-fg-muted">{i.text}</span>
          </span>
        </Link>
        </Tilt>
      ))}
    </div>
  );
}
