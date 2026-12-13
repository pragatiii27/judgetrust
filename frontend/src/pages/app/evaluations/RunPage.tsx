import { useCallback } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { Tabs } from "@/components/ui/tabs";
import { CaseInspector } from "@/features/evaluations/run/CaseInspector";
import { CasesTab } from "@/features/evaluations/run/CasesTab";
import { JudgeTab } from "@/features/evaluations/run/JudgeTab";
import { LivePanel } from "@/features/evaluations/run/LivePanel";
import { LogsTab } from "@/features/evaluations/run/LogsTab";
import { MetricsTab } from "@/features/evaluations/run/MetricsTab";
import { RunHeader } from "@/features/evaluations/run/RunHeader";
import { SummaryTab } from "@/features/evaluations/run/SummaryTab";
import { useRun } from "@/lib/evalQueries";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { ApiError } from "@/lib/api";

type TabId = "summary" | "cases" | "metrics" | "judge" | "logs";

export function RunPage() {
  const { runId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: run, isLoading, error } = useRun(runId);
  const tab = (params.get("tab") as TabId) || "summary";
  const verdict = params.get("verdict") ?? "";
  const criterion = params.get("criterion") ?? "";
  const caseId = params.get("case");

  const patch = useCallback(
    (p: Record<string, string | null>) => {
      setParams(
        (cur) => {
          const next = new URLSearchParams(cur);
          for (const [k, v] of Object.entries(p)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const openCase = useCallback((id: string) => patch({ case: id }), [patch]);
  const openCases = (v: string, crit?: string) => patch({ tab: "cases", verdict: v || null, criterion: crit ?? null });

  if (error instanceof ApiError && error.status === 404) return <NotFoundPage inApp />;
  if (isLoading || !run)
    return (
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
        {error ? <p className="text-sm text-error">{error.message}</p> : <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />}
      </div>
    );

  // Security runs have their own results page.
  if (run.kind === "security") return <Navigate to={`/app/security/runs/${run.id}`} replace />;
  if (run.kind === "bias") return <Navigate to={`/app/reliability?tab=bias&bias=${run.id}`} replace />;
  const live = run.status === "running" || run.status === "queued";
  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <RunHeader run={run} />
      {live && <LivePanel run={run} onOpenCase={openCase} />}
      <Tabs<TabId>
        label="Run sections"
        value={tab}
        onChange={(t) => patch({ tab: t === "summary" ? null : t })}
        tabs={[
          { id: "summary", label: "Summary" },
          { id: "cases", label: "Test cases", badge: <span className="font-mono text-xs opacity-75">{run.total_cases}</span> },
          { id: "metrics", label: "Metrics" },
          { id: "judge", label: "Judge analysis" },
          { id: "logs", label: "Logs" },
        ]}
      />
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-5">
        {tab === "summary" && <SummaryTab run={run} openCases={(v) => openCases(v)} />}
        {tab === "cases" && (
          <CasesTab run={run} verdict={verdict} criterion={criterion} setFilter={(v, c) => patch({ verdict: v || null, criterion: c ?? null })} onOpen={openCase} />
        )}
        {tab === "metrics" && <MetricsTab runId={run.id} openCases={openCases} />}
        {tab === "judge" && <JudgeTab runId={run.id} openCases={(v) => openCases(v)} />}
        {tab === "logs" && <LogsTab runId={run.id} />}
      </div>
      <CaseInspector runId={run.id} caseId={caseId} verdictFilter={criterion ? "" : verdict} onNavigate={openCase} onClose={() => patch({ case: null })} />
    </div>
  );
}
