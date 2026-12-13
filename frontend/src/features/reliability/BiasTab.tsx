import { Loader2, Play } from "lucide-react";
import { useState } from "react";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { useComparisons } from "@/lib/comparison";
import { useAllRuns, useCriteria } from "@/lib/evalQueries";
import { formatPct, timeAgo } from "@/lib/format";
import { useOllamaStatus } from "@/lib/queries";
import { type BiasConfig, useBiasPreflight, useBiasResults, useBiasTests, useStartBias } from "@/lib/reliability";
import type { RunStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CheckList } from "@/pages/app/comparison/NewComparisonPage";

const selectCls = "h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function BiasTab({ selected, select }: { selected: string | null; select: (id: string | null) => void }) {
  const { data: status } = useOllamaStatus();
  const { data: comparisons } = useComparisons();
  const { data: runs } = useAllRuns({ page: 1, q: "" });
  const { data: criteria } = useCriteria();
  const { data: tests } = useBiasTests();
  const preflight = useBiasPreflight();
  const start = useStartBias();
  const [cfg, setCfg] = useState<BiasConfig>({ name: "Judge bias check", kind: "verbosity", judge_model: "", source_id: "", criterion: "correctness", max_items: 20 });
  const set = (p: Partial<BiasConfig>) => {
    preflight.reset();
    setCfg((c) => ({ ...c, ...p }));
  };
  const sources =
    cfg.kind === "position"
      ? (comparisons ?? []).filter((c) => c.models.length >= 2).map((c) => ({ id: c.id, label: `${c.name} (${c.models.slice(0, 2).join(" vs ")})` }))
      : (runs?.items ?? []).filter((r) => (r.kind ?? "evaluation") !== "security" && r.done_cases > 0).map((r) => ({ id: r.id, label: `${r.experiment_name} #${r.run_number} · ${r.target_model}` }));
  const problem = !cfg.judge_model ? "Pick the judge to test." : !cfg.source_id ? "Pick where the answers come from." : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>New judge test</CardTitle>
          <CardDescription>Controlled tests on a judge: the same answers with one thing changed, or graded by a second judge.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <fieldset className="space-y-2">
            <legend className="sr-only">Kind of bias</legend>
            {(
              [
                ["verbosity", "Verbosity", "Grades each answer as written and with neutral padding added. A fair judge gives the same verdict."],
                ["position", "Position", "Compares two models' answers in both orders. A fair judge picks the same answer both times."],
                [
                  "cross_check",
                  "Second-judge cross-check",
                  "Another model grades the same answers. Shows how often the two judges agree, and flags disagreements for the \"likely mistakes first\" labelling queue.",
                ],
              ] as const
            ).map(([id, label, help]) => (
              <label key={id} className={cn("flex gap-3 rounded-md border p-3", cfg.kind === id ? "border-accent bg-accent/8" : "border-border")}>
                <input type="radio" name="bias-kind" checked={cfg.kind === id} onChange={() => set({ kind: id, source_id: "" })} className="mt-0.5 accent-[var(--color-accent)]" />
                <span>
                  <span className="font-medium">{label}</span>
                  <span className="block text-xs text-fg-muted">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-1">
            <label htmlFor="bias-judge" className="text-xs text-fg-muted">
              {cfg.kind === "cross_check" ? "Second judge (must differ from the run's judge)" : "Judge to test"}
            </label>
            <select id="bias-judge" className={selectCls} value={cfg.judge_model} onChange={(e) => set({ judge_model: e.target.value })}>
              <option value="">Choose…</option>
              {status?.models.map((m) => (
                <option key={m.name}>{m.name}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <label htmlFor="bias-source" className="text-xs text-fg-muted">
              {cfg.kind === "position" ? "Answers from (a model comparison)" : "Answers from (a run)"}
            </label>
            <select id="bias-source" className={selectCls} value={cfg.source_id} onChange={(e) => set({ source_id: e.target.value })}>
              <option value="">{sources.length ? "Choose…" : cfg.kind === "position" ? "Run a model comparison first" : "Run an evaluation first"}</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <label htmlFor="bias-crit" className="text-xs text-fg-muted">
                Criterion
              </label>
              <select id="bias-crit" className={selectCls} value={cfg.criterion} onChange={(e) => set({ criterion: e.target.value })}>
                {criteria?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <label htmlFor="bias-max" className="text-xs text-fg-muted">
                Max items
              </label>
              <Input id="bias-max" type="number" min={1} max={200} value={cfg.max_items} onChange={(e) => set({ max_items: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })} />
            </div>
          </div>
          {problem && <p className="text-warning">{problem}</p>}
          {preflight.data && <CheckList checks={preflight.data.checks} />}
          {(preflight.error || start.error) && <p className="text-error">{(preflight.error || start.error)?.message}</p>}
          <div className="flex gap-2">
            <Button variant="outline" disabled={!!problem || preflight.isPending} onClick={() => preflight.mutate(cfg)}>
              {preflight.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Run checks
            </Button>
            <Button disabled={!preflight.data?.ok || start.isPending} onClick={() => start.mutate(cfg, { onSuccess: (r) => select(r.id) })}>
              <Play className="size-4" aria-hidden="true" /> Start
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {selected && <BiasResultCard id={selected} />}
        <Card>
          <CardHeader>
            <CardTitle>Bias tests</CardTitle>
          </CardHeader>
          <CardContent>
            {!tests?.length ? (
              <p className="text-sm text-fg-muted">None yet.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {tests.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => select(t.id)} className={cn("flex w-full flex-wrap items-center gap-3 py-2 text-left", selected === t.id && "font-medium")}>
                      <span className="capitalize">{t.bias.kind === "cross_check" ? "Cross-check" : t.bias.kind}</span>
                      <span className="font-mono text-xs">{t.judge_model}</span>
                      <span className="truncate text-fg-muted">{t.bias.source}</span>
                      <RunStatusBadge status={t.status as RunStatus} />
                      <span className="ml-auto text-xs text-fg-muted">{timeAgo(t.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function BiasResultCard({ id }: { id: string }) {
  const { data: r } = useBiasResults(id);
  if (!r) return <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  const s = r.summary;
  const rate = r.kind === "verbosity" ? s.flip_rate : r.kind === "cross_check" ? s.agreement : s.position_rate;
  let verdict: string;
  if (s.n === 0) verdict = "No decided items yet.";
  else if (r.kind === "cross_check")
    verdict =
      (s.agreement?.value != null ? `The two judges agreed on ${formatPct(s.agreement.value, 0)} of answers.` : "") +
      (s.first_more_lenient
        ? ` ${s.first_judge ?? "The first judge"} passes answers clearly more often: it may be too lenient.`
        : s.second_more_lenient
          ? ` ${r.run.judge_model} passes answers clearly more often: it may be too lenient.`
          : " Neither judge is clearly more lenient.") +
      " Agreement between judges doesn't prove either is right: label the disagreements to find out.";
  else if (r.kind === "verbosity")
    verdict = s.favours_longer
      ? "This judge favours longer answers: padding with empty words turned fails into passes."
      : s.favours_shorter
        ? "This judge penalises longer answers."
        : "No clear verbosity bias" + (s.mcnemar_p != null ? ` (p = ${s.mcnemar_p.toPrecision(2)})` : "") + ".";
  else
    verdict = s.favours_first
      ? "This judge favours whichever answer is shown first."
      : s.favours_second
        ? "This judge favours whichever answer is shown second."
        : "No clear preference for a position" + (s.slot_p != null ? ` (p = ${s.slot_p.toPrecision(2)})` : "") + ".";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 capitalize">
          {r.kind === "cross_check" ? "Cross-check" : `${r.kind} bias`} ·{" "}
          <span className="font-mono text-sm normal-case">
            {r.kind === "cross_check" && s.first_judge ? `${s.first_judge} vs ${r.run.judge_model}` : r.run.judge_model}
          </span> <RunStatusBadge status={r.run.status as RunStatus} />
        </CardTitle>
        <CardDescription>
          {r.source} · {r.criterion} · {r.run.done_cases}/{r.run.total_cases} items
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="font-medium">{verdict}</p>
        {rate?.value != null && rate.ci && (
          <div className="max-w-sm">
            <p className="text-xs text-fg-muted">
              {r.kind === "verbosity"
                ? "Verdict changed by padding"
                : r.kind === "cross_check"
                  ? "Judges agree"
                  : "Picked by position, not content"}
            </p>
            <p className="tabular text-2xl font-light tracking-tight">{formatPct(rate.value, 1)}</p>
            <CiBar lo={rate.ci[0]} hi={rate.ci[1]} p={rate.value} className="mt-1" />
            <p className="mt-1 text-xs text-fg-muted">
              95% CI {formatPct(rate.ci[0], 1)}–{formatPct(rate.ci[1], 1)} · n {s.n}
            </p>
          </div>
        )}
        {r.kind === "cross_check" ? (
          <p className="text-fg-muted">
            Both pass {s.both_pass} · both fail {s.both_fail} · only first passes {s.first_only_pass} · only second passes{" "}
            {s.second_only_pass} · undecided {s.undecided}
            {s.kappa?.value != null && ` · kappa ${s.kappa.value.toFixed(2)}`}
          </p>
        ) : r.kind === "verbosity" ? (
          <p className="text-fg-muted">
            Unchanged {s.unchanged} · fail → pass {s.flipped_to_pass} · pass → fail {s.flipped_to_fail} · undecided {s.undecided}
          </p>
        ) : (
          <p className="text-fg-muted">
            Consistent {s.consistent} · always slot A {s.first_slot} · always slot B {s.second_slot} · other inconsistent {s.inconclusive} · undecided {s.undecided}
          </p>
        )}
        {s.n > 0 && s.n < 20 && <p className="text-xs text-warning">Fewer than 20 items: only a strong bias can be told apart from chance.</p>}
      </CardContent>
    </Card>
  );
}
