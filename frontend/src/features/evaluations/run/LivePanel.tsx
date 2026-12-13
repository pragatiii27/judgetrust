import { Activity, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { RunProgress } from "@/components/layout/ExecutionDrawer";
import { Card } from "@/components/ui/card";
import { useRunCases } from "@/lib/evalQueries";
import { formatDuration } from "@/lib/format";
import type { RunDetail } from "@/lib/types";
import { useLiveStore } from "@/stores/live";
import { VerdictBadge } from "@/components/data/StatusBadge";

/** Live execution view: only real progress from the backend, nothing simulated. */
export function LivePanel({ run, onOpenCase }: { run: RunDetail; onOpenCase: (id: string) => void }) {
  const live = useLiveStore((s) => s.activity[run.id]);
  const connection = useLiveStore((s) => s.connection);
  const activity = live ?? run.activity;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const opFor = activity ? (now - new Date(activity.since).getTime()) / 1000 : null;
  const recent = useRunCases(run.id, { verdict: "pass,fail,indeterminate,error", q: "", page: 1 });
  const latest = [...(recent.data?.items ?? [])].sort((a, b) => b.idx - a.idx).slice(0, 4);
  const pct = run.total_cases ? Math.round((run.done_cases / run.total_cases) * 100) : 0;

  return (
    <Card className="mb-6 p-5" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          {run.status === "running" ? <Loader2 className="size-4 animate-spin text-accent-text" /> : <Activity className="size-4 text-fg-muted" />}
          {run.status === "queued" ? "Waiting in queue" : run.phase === "target" ? "Phase 1 of 2 · collecting target answers" : run.phase === "judge" ? "Phase 2 of 2 · judging answers" : "Running"}
        </div>
        <div className="flex gap-4 font-mono text-xs text-fg-muted">
          <span>{pct}%</span>
          <span>
            {run.done_cases}/{run.total_cases} cases
          </span>
          <span>{run.total_cases - run.done_cases} remaining</span>
        </div>
      </div>
      <div className="mt-3">
        <RunProgress run={run} />
      </div>
      {activity && run.status === "running" && (
        <p className="mt-3 text-sm">
          {activity.operation}
          {opFor != null && opFor > 2 && <span className="ml-2 font-mono text-xs text-fg-muted">{formatDuration(opFor)}</span>}
        </p>
      )}
      {run.phase === "target" && <p className="mt-1 text-xs text-fg-muted">Cases complete during phase 2. All target answers are collected first so the two models don't swap in and out of memory.</p>}
      {connection !== "open" && <p className="mt-2 text-xs text-warning">Live updates disconnected. Reconnecting…</p>}
      {latest.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="mb-2 text-xs font-medium text-fg-muted">Latest results</p>
          <ul className="space-y-1.5">
            {latest.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpenCase(c.id)} className="flex w-full items-center gap-3 rounded px-1 text-left text-sm hover:bg-surface-2">
                  <span className="w-8 font-mono text-xs text-fg-muted">#{c.idx + 1}</span>
                  <span className="flex-1 truncate">{c.prompt}</span>
                  <VerdictBadge verdict={c.verdict} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
