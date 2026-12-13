import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { useCriteria, useRunMetrics } from "@/lib/evalQueries";
import { formatMs, formatPct } from "@/lib/format";
import type { LatencyStats } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Point estimate with its 95% interval on a 0–100% track. */
export function CiBar({ lo, hi, p, className }: { lo: number; hi: number; p: number; className?: string }) {
  return (
    <div className={cn("relative h-2 rounded-full bg-surface-2", className)} aria-hidden="true">
      <div className="absolute top-0 h-2 rounded-full bg-accent/35" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
      <div className="absolute -top-0.5 h-3 w-0.5 rounded bg-accent" style={{ left: `calc(${p * 100}% - 1px)` }} />
    </div>
  );
}

export function MetricLabel({ label, definition }: { label: string; definition: string }) {
  return (
    <Tooltip content={<span className="block max-w-64">{definition}</span>} side="top">
      <span tabIndex={0} className="cursor-help border-b border-dotted border-fg-muted/60">
        {label}
      </span>
    </Tooltip>
  );
}

export function MetricsTab({ runId, openCases }: { runId: string; openCases: (filter: string, criterion?: string) => void }) {
  const { data: m, isLoading } = useRunMetrics(runId);
  const { data: criteria } = useCriteria();
  if (isLoading || !m) return <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  const name = (id: string) => criteria?.find((c) => c.id === id)?.name ?? id;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>By criterion</CardTitle>
          <CardDescription>Click a count to see those cases.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="py-2 pr-4 font-medium">Criterion</th>
                <th className="py-2 pr-4 text-right font-medium">Pass</th>
                <th className="py-2 pr-4 text-right font-medium">Fail</th>
                <th className="py-2 pr-4 text-right font-medium">
                  <MetricLabel label="Indet." definition="The judge's output couldn't be parsed even after one repair prompt. Excluded from pass rate." />
                </th>
                <th className="py-2 pr-4 text-right font-medium">Error</th>
                <th className="py-2 pr-4 text-right font-medium">
                  <MetricLabel label="n" definition="Number of determinate verdicts (pass + fail), the denominator of the pass rate." />
                </th>
                <th className="py-2 pr-4 font-medium">
                  <MetricLabel label="Pass rate (95% CI)" definition="Pass ÷ (pass + fail). The interval is a Wilson score interval: with small n it's wide, which is honest." />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {m.criteria.map((c) => (
                <tr key={c.criterion}>
                  <td className="py-2.5 pr-4 font-medium">{name(c.criterion)}</td>
                  {(["pass", "fail", "indeterminate", "error"] as const).map((k) => (
                    <td key={k} className="py-2.5 pr-4 text-right font-mono">
                      {c[k] > 0 ? (
                        <button type="button" className="hover:text-accent-text hover:underline" onClick={() => openCases("", `${c.criterion}:${k}`)}>
                          {c[k]}
                        </button>
                      ) : (
                        <span className="text-fg-muted">0</span>
                      )}
                    </td>
                  ))}
                  <td className="py-2.5 pr-4 text-right font-mono">{c.n_determinate}</td>
                  <td className="min-w-56 py-2.5 pr-4">
                    {c.pass_rate == null || !c.pass_rate_ci95 ? (
                      <span className="text-xs text-fg-muted">No determinate verdicts</span>
                    ) : (
                      <div className="flex items-center gap-3">
                        <span className="w-28 shrink-0 font-mono text-xs">
                          {formatPct(c.pass_rate)} <span className="text-fg-muted">({formatPct(c.pass_rate_ci95[0])}–{formatPct(c.pass_rate_ci95[1])})</span>
                        </span>
                        <CiBar lo={c.pass_rate_ci95[0]} hi={c.pass_rate_ci95[1]} p={c.pass_rate} className="flex-1" />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {m.criteria.some((c) => c.n_determinate > 0 && c.n_determinate < 30) && (
            <p className="mt-3 text-xs text-fg-muted">Fewer than 30 determinate verdicts: treat these rates as rough, which is why the intervals are wide.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <LatencyCard title="Target model" s={m.latency.target} tps={m.tokens_per_s.target} calls={m.calls.target} />
        <LatencyCard title="Judge model" s={m.latency.judge} tps={m.tokens_per_s.judge} calls={m.calls.judge} />
      </div>
      <p className="text-xs text-fg-muted">
        Timings come from Ollama for each call, measured on this machine (first calls include model load time). {m.calls.failed} call(s) failed and were recorded as errors. No
        cost is shown: local inference has no per-call price.
      </p>
    </div>
  );
}

function LatencyCard({ title, s, tps, calls }: { title: string; s: LatencyStats | null; tps: number | null; calls: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title} latency</CardTitle>
        <CardDescription>{calls} successful calls</CardDescription>
      </CardHeader>
      <CardContent>
        {!s ? (
          <p className="text-sm text-fg-muted">No completed calls yet.</p>
        ) : (
          <dl className="grid grid-cols-5 gap-2 text-center">
            {(
              [
                ["Median", formatMs(s.median_ms)],
                ["Mean", formatMs(s.mean_ms)],
                ["p95", formatMs(s.p95_ms)],
                ["Max", formatMs(s.max_ms)],
                ["Tokens/s", tps ? tps.toFixed(1) : "—"],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-md bg-surface-2/60 p-2">
                <dt className="text-xs text-fg-muted">{k}</dt>
                <dd className="font-mono text-sm">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
