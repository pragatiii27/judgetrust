import { Scale } from "lucide-react";
import { useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { AnnotateTab } from "@/features/reliability/AnnotateTab";
import { BiasTab } from "@/features/reliability/BiasTab";
import { ConsistencyTab } from "@/features/reliability/ConsistencyTab";
import { DisagreementsTab } from "@/features/reliability/DisagreementsTab";
import { MetricsTab } from "@/features/reliability/MetricsTab";
import { TeamTab } from "@/features/reliability/TeamTab";
import { type CalibrationSource, type ReliabilityScope, useScopes } from "@/lib/reliability";

type TabId = "label" | "metrics" | "disagreements" | "consistency" | "team" | "bias";

const selectCls =
  "h-9 rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function ReliabilityPage() {
  const [params, setParams] = useSearchParams();
  const { data: scopes, isLoading } = useScopes();

  const patch = useCallback(
    (p: Record<string, string | null>) =>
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
      ),
    [setParams],
  );

  const tab = (params.get("tab") as TabId) || "label";
  const judge = params.get("judge") || scopes?.[0]?.judge_model || "";
  const criterion = params.get("criterion") ?? "";
  const runId = params.get("run") ?? "";
  const scope: ReliabilityScope = { judge_model: judge || undefined, criterion: criterion || undefined, run_id: runId || undefined };
  const current = scopes?.find((s) => s.judge_model === judge);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title="Judge Reliability"
        description="Label cases blind, then see how far the judge can be trusted, with the evidence behind each number."
      />
      {isLoading ? (
        <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      ) : !scopes?.length ? (
        <EmptyState icon={Scale} title="No judged cases yet" action={<Button asChild><Link to="/app/evaluations/new">New evaluation</Link></Button>}>
          Run an evaluation. Then label its cases here without seeing the judge, and JudgeTrust measures how often the judge gets it right.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs text-fg-muted">
              Judge model
              <select className={selectCls} value={judge} onChange={(e) => patch({ judge: e.target.value, criterion: null })}>
                {scopes.map((s) => (
                  <option key={s.judge_model} value={s.judge_model}>
                    {s.judge_model} ({s.labeled}/{s.judged} labeled)
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-fg-muted">
              Criterion
              <select className={selectCls} value={criterion} onChange={(e) => patch({ criterion: e.target.value || null })}>
                <option value="">All criteria</option>
                {current?.criteria.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.labeled}/{c.judged})
                  </option>
                ))}
              </select>
            </label>
            {runId && (
              <Button variant="ghost" size="sm" onClick={() => patch({ run: null })}>
                Only one run · show all
              </Button>
            )}
          </div>
          <Tabs<TabId>
            label="Reliability sections"
            value={tab}
            onChange={(t) => patch({ tab: t === "label" ? null : t })}
            tabs={[
              { id: "label", label: "Label" },
              { id: "metrics", label: "Metrics" },
              { id: "disagreements", label: "Disagreements" },
              { id: "consistency", label: "Consistency" },
              { id: "team", label: "Team" },
              { id: "bias", label: "Bias tests" },
            ]}
          />
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-5">
            {tab === "label" && <AnnotateTab scope={scope} mode={params.get("mode") === "recheck" ? "recheck" : "label"} setMode={(m) => patch({ mode: m === "label" ? null : m })} />}
            {tab === "metrics" && (
              <MetricsTab
                scope={scope}
                includeUnblinded={params.get("unblinded") === "1"}
                calibration={calibrationParam(params.get("calibration"))}
                setUnblinded={(v) => patch({ unblinded: v ? "1" : null })}
                setCalibration={(v) => patch({ calibration: v || null })}
                openDisagreements={(kind) => patch({ tab: "disagreements", kind })}
              />
            )}
            {tab === "disagreements" && <DisagreementsTab scope={scope} kind={params.get("kind") || "all"} setKind={(k) => patch({ kind: k === "all" ? null : k })} />}
            {tab === "bias" && <BiasTab selected={params.get("bias")} select={(id) => patch({ bias: id })} />}
            {tab === "team" && <TeamTab scope={scope} startOverlap={() => patch({ tab: null })} />}
            {tab === "consistency" && <ConsistencyTab scope={scope} startRechecks={() => patch({ tab: null, mode: "recheck" })} />}
          </div>
        </>
      )}
    </div>
  );
}

/** "1" is the old link format for self-reported calibration. */
function calibrationParam(v: string | null): CalibrationSource {
  if (v === "1" || v === "self_reported") return "self_reported";
  return v === "token_probability" ? "token_probability" : "";
}
