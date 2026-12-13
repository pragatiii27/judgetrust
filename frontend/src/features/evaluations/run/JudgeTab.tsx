import { Link } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useRunMetrics } from "@/lib/evalQueries";
import { formatPct } from "@/lib/format";
import { MetricLabel } from "./MetricsTab";

/** What can be said about the judge from this run alone. Agreement with humans lives in the Reliability Lab. */
export function JudgeTab({ runId, openCases }: { runId: string; openCases: (filter: string) => void }) {
  const { data: m } = useRunMetrics(runId);
  if (!m) return <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  const p = m.judge_parsing;
  const conf = m.self_reported_confidence;
  const maxBin = Math.max(1, ...conf.histogram);
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-surface-2/40 p-4 text-sm">
        This tab covers what the run itself shows about the judge: whether its output was usable, and what it said about its own confidence.{" "}
        <strong>Whether the judge was right</strong> needs independent human labels, which arrive in the{" "}
        <Link to="/app/reliability" className="text-accent-text hover:underline">
          Judge Reliability Lab
        </Link>.
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Output format reliability</CardTitle>
          <CardDescription>Every judge reply must be a JSON verdict. Small models sometimes fail at that.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["Parsed first time", p.ok, "The reply was a valid verdict."],
                ["Fixed by repair prompt", p.repaired, "The first reply was invalid; a second request asking for JSON only produced a valid verdict."],
                ["Unparseable", p.failed, "Still invalid after the repair prompt. Recorded as indeterminate, never as a pass."],
                ["Call failed", p.call_error, "The judge call itself errored (timeout, crash)."],
              ] as const
            ).map(([k, v, def]) => (
              <div key={k} className="rounded-md bg-surface-2/60 p-3">
                <dt className="text-xs text-fg-muted">
                  <MetricLabel label={k} definition={def} />
                </dt>
                <dd className="mt-1 tabular text-xl font-light tracking-tight">
                  {v} <span className="text-xs text-fg-muted">{p.total ? formatPct(v / p.total) : ""}</span>
                </dd>
              </div>
            ))}
          </dl>
          {p.failed + p.call_error > 0 && (
            <button type="button" className="mt-3 text-sm text-accent-text hover:underline" onClick={() => openCases("indeterminate,error")}>
              Inspect the affected cases →
            </button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Self-reported confidence</CardTitle>
          <CardDescription>{conf.note}</CardDescription>
        </CardHeader>
        <CardContent>
          {conf.n === 0 ? (
            <p className="text-sm text-fg-muted">The judge gave no numeric confidence in [0, 1] for any verdict.</p>
          ) : (
            <>
              <div className="flex h-32 items-end gap-2" role="img" aria-label={`Histogram of ${conf.n} self-reported confidence values`}>
                {conf.histogram.map((n, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <span className="font-mono text-xs text-fg-muted">{n}</span>
                    <div className="w-full rounded-t bg-cyan/60" style={{ height: `${(n / maxBin) * 90}px` }} />
                    <span className="text-[10px] text-fg-muted">
                      {(i * 0.2).toFixed(1)}–{((i + 1) * 0.2).toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-fg-muted">
                {conf.n} values, mean {conf.mean?.toFixed(2)}. Treat this as the model's own claim, not a probability: whether it matches real accuracy is what calibration
                in the Judge Reliability Lab measures against human labels.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
