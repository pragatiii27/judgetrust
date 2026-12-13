import { printReport } from "@/lib/printReport";
import { Copy, FileDown, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { PageHeader } from "@/components/data/PageHeader";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { ApiError, href } from "@/lib/api";
import { type ComparisonResults, type PairResult, useComparison } from "@/lib/comparison";
import { useCriteria, useDeleteExperiment } from "@/lib/evalQueries";
import { formatMs, formatPct } from "@/lib/format";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { CheckList } from "./NewComparisonPage";

export function ComparisonPage() {
  const { expId = "" } = useParams();
  const { data: r, isLoading, error } = useComparison(expId);
  const { data: criteria } = useCriteria();
  const del = useDeleteExperiment();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState(false);
  if (error instanceof ApiError && error.status === 404) return <NotFoundPage inApp />;
  if (isLoading || !r) return <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8"><div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" /></div>;
  const critName = (id: string) => criteria?.find((c) => c.id === id)?.name ?? id;
  const running = ["queued", "running"].includes(r.status);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title={r.name}
        description={
          (r.description ? `${r.description} ` : "") +
          `Judge ${r.judge_model} · ${r.dataset?.name} v${r.dataset?.version} · ${r.criteria.map(critName).join(", ")}`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={href(`/api/comparisons/${r.id}/report.md`)} download>
                <FileDown className="size-4" aria-hidden="true" /> Report (.md)
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={href(`/api/comparisons/${r.id}/report.html`)} download>
                <FileDown className="size-4" aria-hidden="true" /> Report (.html)
              </a>
            </Button>
            <Button variant="outline" size="sm" onClick={() => printReport(`/api/comparisons/${r.id}/report.html`)}>
              <Printer className="size-4" aria-hidden="true" /> PDF
              <span className="sr-only"> (opens the print dialog; choose Save as PDF)</span>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to={`/app/comparison/new?from=${r.id}`}>
                <Copy className="size-4" aria-hidden="true" /> Run again
              </Link>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirm(true)} disabled={running} aria-label="Delete comparison">
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Runs</CardTitle>
          <CardDescription>{running ? "Models run one after another. This page updates as they finish." : "One run per model. Open a run to inspect its cases."}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          {r.models.map((m) => (
            <Link key={m.run.id} to={`/app/runs/${m.run.id}`} className="flex items-center gap-3 rounded-md border border-border px-3 py-2 text-sm hover:border-accent">
              <span className="font-mono">{m.model}</span>
              <RunStatusBadge status={m.run.status} />
              <span className="text-xs text-fg-muted">
                {m.run.done_cases}/{m.run.total_cases}
              </span>
            </Link>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Fairness checks</CardTitle>
        </CardHeader>
        <CardContent>
          <CheckList checks={r.fairness} />
          <JudgeNote r={r} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Results</CardTitle>
          <CardDescription>Case pass rate with 95% intervals. Undecided cases are excluded, never counted as passes.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="py-2 pr-4 font-medium">Model</th>
                <th className="w-[38%] py-2 pr-4 font-medium">Pass rate</th>
                <th className="py-2 pr-4 font-medium">Decided</th>
                <th className="py-2 pr-4 font-medium">Undecided</th>
                <th className="py-2 pr-4 font-medium">Median latency</th>
                <th className="py-2 font-medium">Tokens/s</th>
              </tr>
            </thead>
            <tbody>
              {r.models.map((m) => {
                const mm = m.metrics;
                return (
                  <tr key={m.model} className="border-t border-border">
                    <td className="py-2 pr-4">
                      <span className="font-mono">{m.model}</span>
                      <span className="block text-xs text-fg-muted">
                        {m.parameter_size} {m.quantization}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <span className="font-mono">{formatPct(mm.case_pass_rate, 1)}</span>
                      {mm.case_pass_rate != null && mm.case_pass_rate_ci95 && (
                        <>
                          <CiBar lo={mm.case_pass_rate_ci95[0]} hi={mm.case_pass_rate_ci95[1]} p={mm.case_pass_rate} className="mt-1" />
                          <span className="text-xs text-fg-muted">
                            95% CI {formatPct(mm.case_pass_rate_ci95[0], 1)}–{formatPct(mm.case_pass_rate_ci95[1], 1)}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="py-2 pr-4 font-mono">{mm.n_determinate_cases}</td>
                    <td className="py-2 pr-4 font-mono">{mm.cases.indeterminate + mm.cases.error}</td>
                    <td className="py-2 pr-4 font-mono">{formatMs(mm.latency.target?.median_ms)}</td>
                    <td className="py-2 font-mono">{mm.tokens_per_s.target == null ? "—" : mm.tokens_per_s.target.toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Head to head</CardTitle>
          <CardDescription>
            Each pair compared on the cases both models were graded on (exact McNemar test). Overlapping intervals above don't settle this; the paired test does.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {r.pairs.map((p) => (
            <PairCard key={`${p.a}|${p.b}`} p={p} />
          ))}
        </CardContent>
      </Card>

      {r.criteria.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>By criterion</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-fg-muted">
                <tr>
                  <th className="py-2 pr-4 font-medium">Criterion</th>
                  {r.models.map((m) => (
                    <th key={m.model} className="py-2 pr-4 font-mono font-medium">
                      {m.model}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.criteria.map((cid) => (
                  <tr key={cid} className="border-t border-border">
                    <td className="py-2 pr-4">{critName(cid)}</td>
                    {r.models.map((m) => {
                      const c = m.metrics.criteria.find((x) => x.criterion === cid);
                      return (
                        <td key={m.model} className="py-2 pr-4">
                          {c?.pass_rate != null && c.pass_rate_ci95 ? (
                            <div className="max-w-48">
                              <span className="font-mono">{formatPct(c.pass_rate)}</span>
                              <span className="ml-1 text-xs text-fg-muted">n {c.n_determinate}</span>
                              <CiBar lo={c.pass_rate_ci95[0]} hi={c.pass_rate_ci95[1]} p={c.pass_rate} className="mt-1" />
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this comparison?"
        confirmLabel="Delete"
        destructive
        pending={del.isPending}
        onConfirm={() => del.mutate(r.id, { onSuccess: () => navigate("/app/comparison") })}
      >
        Its runs, cases, model responses and any labels on them are deleted. This can't be undone.
      </ConfirmDialog>
    </div>
  );
}

function PairCard({ p }: { p: PairResult }) {
  const headline =
    p.verdict === "a_better" ? `${p.a} did better` : p.verdict === "b_better" ? `${p.b} did better` : p.verdict === "no_data" ? "No cases to compare yet" : "No clear difference";
  return (
    <div className="rounded-md border border-border p-3 text-sm">
      <p className="font-mono text-xs text-fg-muted">
        {p.a} vs {p.b}
      </p>
      <p className="mt-1 font-medium">{headline}</p>
      {p.n > 0 && (
        <p className="mt-1 text-xs text-fg-muted">
          {p.n} paired cases: only {p.a} passed {p.only_a_passed}, only {p.b} passed {p.only_b_passed}, both passed {p.both_pass}, both failed {p.both_fail}.
          {p.mcnemar_p != null ? ` p = ${p.mcnemar_p.toPrecision(2)}.` : " They never disagreed."}
          {p.verdict === "no_clear_difference" && p.n < 30 && " With this few cases, only big gaps can be detected."}
        </p>
      )}
    </div>
  );
}

function JudgeNote({ r }: { r: ComparisonResults }) {
  const j = r.judge_reliability;
  if (!j) return null;
  if (!j.checked)
    return (
      <p className="mt-3 text-sm text-fg-muted">
        The judge ({r.judge_model}) hasn't been checked against your labels.{" "}
        <Link to={`/app/reliability?judge=${encodeURIComponent(r.judge_model ?? "")}`} className="text-accent-text hover:underline">
          Label a sample
        </Link>{" "}
        to see how often it's wrong.
      </p>
    );
  return (
    <p className="mt-3 text-sm text-fg-muted">
      Judge checked against {j.n} of your blind labels ({j.evidence} evidence):{" "}
      {j.evidence === "insufficient" ? "not enough yet to estimate its error rates." : `it misses ${formatPct(j.false_pass_rate.value)} of failures and flags ${formatPct(j.false_fail_rate.value)} of good answers.`}
    </p>
  );
}
