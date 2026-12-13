import { printReport } from "@/lib/printReport";
import { href } from "@/lib/api";
import { Copy, Download, FileText, Pause, Play, Printer, RefreshCcw, RotateCcw, Square } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { useRerun, useRunControl } from "@/lib/evalQueries";
import type { RunDetail } from "@/lib/types";
import { preflightMessage } from "@/pages/app/evaluations/EvaluationsPage";
import { toast } from "@/stores/toast";

export function RunHeader({ run }: { run: RunDetail }) {
  const control = useRunControl();
  const rerun = useRerun();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const active = run.status === "running" || run.status === "queued";
  const act = (action: "pause" | "resume" | "cancel" | "retry_errors") =>
    control.mutate(
      { id: run.id, action },
      {
        onError: (e) => toast.error(e.message),
        onSuccess: () => {
          setConfirm(false);
          if (action === "retry_errors") toast.info("Errored cases were queued again.");
        },
      },
    );

  // Comparison runs are rerun together from the comparison page, never one model at a time.
  const inComparison = "comparison" in (run.config ?? {});
  const inStudy = run.kind === "adaptive";
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 pb-5">
      <div className="min-w-0">
        <p className="text-xs text-fg-muted">
          {inStudy ? (
            <Link to={`/app/adaptive/${run.experiment_id}`} className="hover:text-fg">
              Adaptive study
            </Link>
          ) : inComparison ? (
            <Link to={`/app/comparison/${run.experiment_id}`} className="hover:text-fg">
              Comparison
            </Link>
          ) : (
            <Link to="/app/evaluations" className="hover:text-fg">
              Evaluations
            </Link>
          )}{" "}
          / Run #{run.run_number}
          {run.parent_run_id && (
            <>
              {" "}
              · rerun of{" "}
              <Link to={`/app/runs/${run.parent_run_id}`} className="text-accent-text hover:underline">
                run #{run.sibling_runs.find((s) => s.id === run.parent_run_id)?.run_number ?? "?"}
              </Link>
            </>
          )}
        </p>
        <h1 className="jt-display mt-2 flex flex-wrap items-center gap-3 text-3xl sm:text-4xl">
          {run.experiment_name} <RunStatusBadge status={run.status} />
        </h1>
        <p className="mt-1 text-sm text-fg-muted">
          <span className="font-mono text-accent-text">{run.target_model}</span> judged by <span className="font-mono text-cyan">{run.judge_model}</span> on {run.dataset_name}
        </p>
        {run.description && <p className="mt-3 max-w-3xl text-[0.95rem] leading-relaxed text-fg-muted">{run.description}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {active && (
          <Button variant="outline" size="sm" onClick={() => act("pause")} disabled={control.isPending}>
            <Pause /> Pause
          </Button>
        )}
        {(run.status === "paused" || run.status === "interrupted" || run.status === "failed") && run.counts.pending > 0 && (
          <Button size="sm" onClick={() => act("resume")} disabled={control.isPending}>
            <Play /> Resume
          </Button>
        )}
        {(active || run.status === "paused" || run.status === "interrupted" || (run.status === "failed" && run.counts.pending > 0)) && (
          <Button variant="outline" size="sm" onClick={() => setConfirm(true)} disabled={control.isPending}>
            <Square /> Cancel
          </Button>
        )}
        {!active && run.counts.error > 0 && (
          <Button variant="outline" size="sm" onClick={() => act("retry_errors")} disabled={control.isPending}>
            <RefreshCcw /> Retry {run.counts.error} error{run.counts.error > 1 ? "s" : ""}
          </Button>
        )}
        {!active && !inComparison && !inStudy && (
          <Button
            variant="outline"
            size="sm"
            disabled={rerun.isPending}
            onClick={() =>
              rerun.mutate(run.id, {
                onSuccess: (n) => navigate(`/app/runs/${n.id}`),
                onError: (e) => toast.error(`Rerun failed: ${preflightMessage(e)}`),
              })
            }
          >
            <RotateCcw /> Rerun
          </Button>
        )}
        <Button variant="outline" size="sm" asChild>
          <Link to={`/app/evaluations/new?from=${run.id}`}>
            <Copy /> Duplicate
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={href(`/api/runs/${run.id}/export.csv`)} download>
            <Download /> CSV
          </a>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={href(`/api/runs/${run.id}/export.json`)} download>
            <Download /> JSON
          </a>
        </Button>
<Button variant="outline" size="sm" onClick={() => printReport(`/api/runs/${run.id}/report.html`)}>
          <Printer /> PDF<span className="sr-only"> (opens the print dialog; choose Save as PDF)</span>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <a href={href(`/api/runs/${run.id}/report.html`)} download>
            <FileText /> Report
          </a>
        </Button>
      </div>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Cancel this run?" confirmLabel="Cancel run" destructive pending={control.isPending} onConfirm={() => act("cancel")}>
        <p>Completed cases are kept. Unfinished cases are marked skipped and the run can't be resumed. You can rerun it later.</p>
      </ConfirmDialog>
    </div>
  );
}
