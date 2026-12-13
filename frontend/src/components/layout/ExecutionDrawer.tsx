import { ChevronDown, ChevronUp, Pause, Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useMatch } from "react-router-dom";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { useActiveRuns, useRunControl } from "@/lib/evalQueries";
import { formatDuration } from "@/lib/format";
import type { RunSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLiveStore } from "@/stores/live";
import { toast } from "@/stores/toast";

/** Persistent panel that follows the user around the workspace while runs are active. */
export function ExecutionDrawer() {
  const { data: all } = useActiveRuns();
  const [open, setOpen] = useState(true);
  // On a run's own page the live panel already shows it, so don't cover the page with a duplicate.
  const here = useMatch("/app/runs/:runId")?.params.runId;
  const runs = all?.filter((r) => r.id !== here);
  if (!runs || runs.length === 0) return null;
  const running = runs.find((r) => r.status === "running") ?? runs[0];
  const queued = runs.filter((r) => r.status === "queued").length;

  return (
    <section
      aria-label="Active runs"
      className="fixed bottom-4 right-4 z-30 w-[min(92vw,22rem)] rounded-lg border border-border bg-surface shadow-xl"
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm"
        aria-expanded={open}
      >
        <span className={cn("size-2 rounded-full", running.status === "running" ? "animate-pulse bg-accent" : "bg-warning")} aria-hidden="true" />
        <span className="flex-1 font-medium">
          {runs.length} active run{runs.length > 1 ? "s" : ""}
          {queued > 0 && running.status === "running" && <span className="font-normal text-fg-muted"> · {queued} queued</span>}
        </span>
        {open ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
      </button>
      {open && (
        <div className="max-h-[50vh] divide-y divide-border overflow-y-auto border-t border-border">
          {runs.map((r) => (
            <RunItem key={r.id} run={r} />
          ))}
        </div>
      )}
    </section>
  );
}

function useLiveElapsed(run: RunSummary): number {
  const [now, setNow] = useState(() => Date.now());
  const [base] = useState(() => ({ at: Date.now(), elapsed: run.elapsed_s }));
  useEffect(() => {
    if (run.status !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [run.status]);
  if (run.status !== "running") return run.elapsed_s;
  // Server elapsed is refreshed after each case; tick locally in between.
  return run.elapsed_s === base.elapsed ? base.elapsed + (now - base.at) / 1000 : run.elapsed_s;
}

export function RunProgress({ run }: { run: RunSummary }) {
  const pct = run.total_cases ? (run.done_cases / run.total_cases) * 100 : 0;
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-surface-2"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={run.total_cases}
      aria-valuenow={run.done_cases}
      aria-label={`${run.done_cases} of ${run.total_cases} cases done`}
    >
      <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

function RunItem({ run }: { run: RunSummary }) {
  const activity = useLiveStore((s) => s.activity[run.id]);
  const logs = useLiveStore((s) => s.logs[run.id]);
  const lastIssue = [...(logs ?? [])].reverse().find((l) => l.level !== "info");
  const elapsed = useLiveElapsed(run);
  const control = useRunControl();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const act = (action: "pause" | "resume" | "cancel") =>
    control.mutate({ id: run.id, action }, { onError: (e) => toast.error(e.message), onSuccess: () => setConfirmCancel(false) });

  return (
    <div className="space-y-2 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <Link to={`/app/runs/${run.id}`} className="min-w-0 font-medium hover:text-accent-text">
          <span className="block truncate">{run.experiment_name}</span>
        </Link>
        <RunStatusBadge status={run.status} className="shrink-0" />
      </div>
      <RunProgress run={run} />
      <div className="flex justify-between text-xs text-fg-muted">
        <span>
          {run.done_cases} done · {run.total_cases - run.done_cases} remaining
        </span>
        <span className="font-mono">{formatDuration(elapsed)}</span>
      </div>
      {run.status === "running" && activity && <p className="truncate text-xs text-fg-muted" title={activity.operation}>{activity.operation}</p>}
      {run.status === "queued" && <p className="text-xs text-fg-muted">Waiting for the runner.</p>}
      {run.status === "interrupted" && <p className="text-xs text-warning">Interrupted when the backend stopped. Resume to continue.</p>}
      {lastIssue && <p className={cn("truncate text-xs", lastIssue.level === "error" ? "text-error" : "text-warning")} title={lastIssue.message}>{lastIssue.message}</p>}
      <div className="flex gap-1.5">
        {(run.status === "running" || run.status === "queued") && (
          <Button size="sm" variant="outline" onClick={() => act("pause")} disabled={control.isPending}>
            <Pause /> Pause
          </Button>
        )}
        {(run.status === "paused" || run.status === "interrupted") && (
          <Button size="sm" variant="outline" onClick={() => act("resume")} disabled={control.isPending}>
            <Play /> Resume
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(true)} disabled={control.isPending}>
          <Square /> Cancel
        </Button>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this run?"
        confirmLabel="Cancel run"
        destructive
        pending={control.isPending}
        onConfirm={() => act("cancel")}
      >
        <p>Completed cases are kept. Unfinished cases are marked skipped. You can't resume a cancelled run, but you can rerun it.</p>
      </ConfirmDialog>
    </div>
  );
}
