import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CiBar, MetricLabel } from "@/features/evaluations/run/MetricsTab";
import { formatPct } from "@/lib/format";
import { type CalibrationSource, type Proportion, type ReliabilityMetrics, type ReliabilityScope, useReliabilityMetrics } from "@/lib/reliability";
import { cn } from "@/lib/utils";

const DEF = {
  agreement: "Share of cases where the judge's verdict matched yours.",
  false_pass_rate: "Of the cases you marked fail, how many the judge passed. These are the failures the judge would hide.",
  false_fail_rate: "Of the cases you marked pass, how many the judge failed. False alarms.",
  recall: "Of the cases you marked fail, how many the judge also failed (1 − false pass rate).",
  precision: "When the judge says fail, how often you agreed.",
  specificity: "Of the cases you marked pass, how many the judge also passed.",
  f1: "Balance of precision and recall for catching failures. Interval from 2,000 bootstrap resamples (fixed seed).",
  kappa: "Agreement beyond what chance would give, from −1 to 1. 0 = no better than chance.",
  pabak: "Kappa adjusted for prevalence and bias. Read it next to kappa when one verdict dominates.",
};

export function MetricsTab({
  scope,
  includeUnblinded,
  calibration,
  setUnblinded,
  setCalibration,
  openDisagreements,
}: {
  scope: ReliabilityScope;
  includeUnblinded: boolean;
  calibration: CalibrationSource;
  setUnblinded: (v: boolean) => void;
  setCalibration: (v: CalibrationSource) => void;
  openDisagreements: (kind: string) => void;
}) {
  const { data: m, isLoading, error } = useReliabilityMetrics(scope, { includeUnblinded, calibration });
  if (error) return <p className="text-sm text-error">{error.message}</p>;
  if (isLoading || !m) return <div className="h-72 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  const insufficient = m.evidence.state === "insufficient";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={includeUnblinded} onChange={(e) => setUnblinded(e.target.checked)} className="accent-[var(--color-accent)]" />
          Include unblinded labels
        </label>
        <label className="inline-flex items-center gap-2">
          Calibration
          <select
            value={calibration}
            onChange={(e) => setCalibration(e.target.value as CalibrationSource)}
            className="h-8 rounded-md border border-border bg-surface px-2 text-sm"
          >
            <option value="">Off</option>
            <option value="self_reported">Self-reported confidence</option>
            <option value="token_probability">Token probability</option>
          </select>
        </label>
      </div>

      <EvidenceBanner m={m} />
      <CountsLine m={m} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Judge vs you</CardTitle>
            <CardDescription>Positive class = fail. Your label is the reference. 95% intervals.</CardDescription>
          </CardHeader>
          <CardContent>
            {insufficient ? (
              <p className="text-sm text-fg-muted">Metrics are hidden until there's enough evidence. The counts on the right are real; any rate from them would mostly be noise.</p>
            ) : (
              <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <PropMetric label="False pass rate" def={DEF.false_pass_rate} p={m.metrics.false_pass_rate} highlight />
                <PropMetric label="False fail rate" def={DEF.false_fail_rate} p={m.metrics.false_fail_rate} />
                <PropMetric label="Agreement" def={DEF.agreement} p={m.metrics.agreement} />
                <KappaMetric m={m} />
                <PropMetric label="Recall (failures caught)" def={DEF.recall} p={m.metrics.recall} />
                <PropMetric label="Precision" def={DEF.precision} p={m.metrics.precision} />
                <PropMetric label="Specificity" def={DEF.specificity} p={m.metrics.specificity} />
                <div>
                  <MetricLabel label="F1" definition={DEF.f1} />
                  <p className="mt-1 tabular text-2xl font-light tracking-tight">{m.metrics.f1.value == null ? "—" : m.metrics.f1.value.toFixed(2)}</p>
                  <p className="text-xs text-fg-muted">
                    {m.metrics.f1.ci ? `95% CI ${m.metrics.f1.ci[0].toFixed(2)}–${m.metrics.f1.ci[1].toFixed(2)}` : "No interval (too few failures to resample)"}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        <ConfusionMatrix m={m} openDisagreements={openDisagreements} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <LeniencyCard m={m} />
        <CalibrationCard m={m} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <LengthCard m={m} />
        <SelfJudgingCard m={m} />
      </div>

      {m.by_criterion.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle>By criterion</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-fg-muted">
                <tr>
                  <th className="py-1.5 font-medium">Criterion</th>
                  <th className="py-1.5 font-medium">n</th>
                  <th className="py-1.5 font-medium">Agreement</th>
                  <th className="py-1.5 font-medium">Kappa</th>
                  <th className="py-1.5 font-medium">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {m.by_criterion.map((r) => (
                  <tr key={r.criterion.id} className="border-t border-border">
                    <td className="py-1.5">{r.criterion.name}</td>
                    <td className="py-1.5 font-mono">{r.n}</td>
                    <td className="py-1.5 font-mono">{r.evidence === "insufficient" ? "—" : formatPct(r.agreement.value)}</td>
                    <td className="py-1.5 font-mono">{r.evidence === "insufficient" || r.kappa == null ? "—" : r.kappa.toFixed(2)}</td>
                    <td className="py-1.5 text-xs">{r.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function EvidenceBanner({ m }: { m: ReliabilityMetrics }) {
  const s = m.evidence.state;
  const Icon = s === "adequate" ? CheckCircle2 : s === "limited" ? Info : AlertTriangle;
  const tone = s === "adequate" ? "border-success/40 bg-success/5" : s === "limited" ? "border-cyan/40 bg-cyan/5" : "border-warning/50 bg-warning/5";
  const title = s === "adequate" ? "Enough evidence to read these numbers" : s === "limited" ? "Limited evidence: read the intervals, not the point values" : "Insufficient evidence";
  return (
    <div className={cn("flex gap-3 rounded-lg border p-4 text-sm", tone)} role="status">
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        {m.evidence.reasons.map((r) => (
          <p key={r} className="text-fg-muted">
            {r}
          </p>
        ))}
      </div>
    </div>
  );
}

function CountsLine({ m }: { m: ReliabilityMetrics }) {
  const c = m.counts;
  const parts = [
    c.human_uncertain && `${c.human_uncertain} you marked unsure`,
    c.judge_undecided && `${c.judge_undecided} the judge couldn't decide`,
    c.unblinded_excluded && `${c.unblinded_excluded} unblinded (left out)`,
    c.targeted_excluded && `${c.targeted_excluded} from "likely mistakes first" (left out)`,
  ].filter(Boolean);
  const t = m.targeted;
  return (
    <p className="text-sm text-fg-muted">
      Judge <span className="font-mono text-fg">{m.scope.judge_model}</span>: using <span className="font-mono text-fg">{c.used}</span> of {c.labeled} labels
      {parts.length > 0 && <> ({parts.join(", ")})</>}.
      {m.judge_undecided.n > 0 && m.judge_undecided.k > 0 && (
        <> The judge gave no usable verdict on {formatPct(m.judge_undecided.value)} of items you could decide; those never count as passes.</>
      )}
      {t && t.n > 0 && (
        <>
          {" "}
          The {t.n} label(s) from the "likely mistakes first" queue aren't a fair sample, so they stay out of the rates. In
          them you found <span className="text-fg">{t.false_pass} false pass(es)</span> and{" "}
          <span className="text-fg">{t.false_fail} false fail(s)</span>.
        </>
      )}
    </p>
  );
}

function PropMetric({ label, def, p, highlight }: { label: string; def: string; p: Proportion; highlight?: boolean }) {
  return (
    <div>
      <MetricLabel label={label} definition={def} />
      <p className={cn("mt-1 tabular text-2xl font-light tracking-tight", highlight && "text-warning")}>{formatPct(p.value, 1)}</p>
      {p.ci && p.value != null ? (
        <>
          <CiBar lo={p.ci[0]} hi={p.ci[1]} p={p.value} className="mt-1.5" />
          <p className="mt-1 text-xs text-fg-muted">
            95% CI {formatPct(p.ci[0], 1)}–{formatPct(p.ci[1], 1)} · {p.k}/{p.n}
          </p>
        </>
      ) : (
        <p className="text-xs text-fg-muted">Undefined (0 cases in the denominator)</p>
      )}
    </div>
  );
}

function KappaMetric({ m }: { m: ReliabilityMetrics }) {
  const k = m.kappa;
  const to01 = (x: number) => (x + 1) / 2;
  return (
    <div>
      <MetricLabel label="Cohen's kappa" definition={DEF.kappa} />
      <p className="mt-1 tabular text-2xl font-light tracking-tight">{k.value == null ? "—" : k.value.toFixed(2)}</p>
      {k.value != null && k.ci ? (
        <>
          <CiBar lo={to01(k.ci[0])} hi={to01(k.ci[1])} p={to01(k.value)} className="mt-1.5" />
          <p className="mt-1 text-xs text-fg-muted">
            95% CI {k.ci[0].toFixed(2)}–{k.ci[1].toFixed(2)} ·{" "}
            <MetricLabel label={`PABAK ${k.pabak?.toFixed(2)}`} definition={DEF.pabak} />
          </p>
        </>
      ) : (
        <p className="text-xs text-fg-muted">Undefined</p>
      )}
      {k.notes.map((n) => (
        <p key={n} className="mt-1 text-xs text-warning">
          {n}
        </p>
      ))}
    </div>
  );
}

function ConfusionMatrix({ m, openDisagreements }: { m: ReliabilityMetrics; openDisagreements: (k: string) => void }) {
  const c = m.confusion;
  const cell = (n: number, label: string, tone: string, onClick?: () => void) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick || n === 0}
      className={cn("rounded-md border p-3 text-left disabled:cursor-default", tone, onClick && n > 0 && "hover:ring-2 hover:ring-accent/40")}
    >
      <span className="block tabular text-3xl font-light tracking-tight">{n}</span>
      <span className="text-xs text-fg-muted">{label}</span>
    </button>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Confusion matrix</CardTitle>
        <CardDescription>n = {c.n}. Click a disagreement to review it.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-sm" role="table" aria-label="Confusion matrix">
          {/* display:contents keeps the grid layout while giving screen readers real rows and cells. */}
          <div role="row" className="contents">
            <span role="cell" />
            <span className="text-center text-xs text-fg-muted" role="columnheader">Judge: fail</span>
            <span className="text-center text-xs text-fg-muted" role="columnheader">Judge: pass</span>
          </div>
          <div role="row" className="contents">
            <span className="self-center text-xs text-fg-muted" role="rowheader">You: fail</span>
            <div role="cell" className="grid">{cell(c.tp, "caught", "border-success/40")}</div>
            <div role="cell" className="grid">
              {cell(c.fn, "false pass (missed)", "border-error/50 bg-error/5", () => openDisagreements("false_pass"))}
            </div>
          </div>
          <div role="row" className="contents">
            <span className="self-center text-xs text-fg-muted" role="rowheader">You: pass</span>
            <div role="cell" className="grid">
              {cell(c.fp, "false fail (false alarm)", "border-warning/50 bg-warning/5", () => openDisagreements("false_fail"))}
            </div>
            <div role="cell" className="grid">{cell(c.tn, "agreed pass", "border-success/40")}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function LeniencyCard({ m }: { m: ReliabilityMetrics }) {
  const l = m.leniency;
  const insufficient = m.evidence.state === "insufficient";
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bias: lenient or strict?</CardTitle>
        <CardDescription>Do the judge's mistakes lean one way? Exact McNemar test on the disagreements.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>
          <span className="font-mono">{l.false_passes}</span> false passes vs <span className="font-mono">{l.false_fails}</span> false fails.
        </p>
        {l.mcnemar_p == null ? (
          <p className="text-fg-muted">No disagreements yet, so there's nothing to test.</p>
        ) : insufficient ? (
          <p className="text-fg-muted">Not enough evidence to test yet.</p>
        ) : (
          <p>
            {l.significant ? (
              <>
                The judge is <strong>{l.direction === "lenient" ? "too lenient" : "too strict"}</strong> (p = {l.mcnemar_p.toPrecision(2)}).{" "}
                {l.direction === "lenient" ? "It tends to pass answers you'd fail." : "It tends to fail answers you'd pass."}
              </>
            ) : (
              <>
                No clear lean (p = {l.mcnemar_p.toPrecision(2)}). The imbalance could be chance.
              </>
            )}
          </p>
        )}
        <p className="text-xs text-fg-muted">
          You failed {formatPct(l.human_fail_rate.value)} of cases; the judge failed {formatPct(l.judge_fail_rate.value)}.
        </p>
      </CardContent>
    </Card>
  );
}

function CalibrationCard({ m }: { m: ReliabilityMetrics }) {
  const cal = m.calibration;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Calibration</CardTitle>
        <CardDescription>Does the judge's confidence match how often it's right?</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!cal.available ? (
          <p className="text-fg-muted">{cal.reason}</p>
        ) : (
          <>
            {cal.source === "token_probability" ? (
              <p className="text-xs text-fg-muted">
                Source: the probability the judge's tokens gave its verdict, against the other verdict. Measured, not
                stated, but still only as good as the model: small models are often overconfident.
              </p>
            ) : (
              <p className="text-xs text-warning">Source: self-reported by the judge. Uncalibrated by nature; treat as a rough signal.</p>
            )}
            <div className="space-y-1.5">
              {cal.bins
                ?.filter((b) => b.n > 0)
                .map((b) => (
                  <div key={b.lo} className="grid grid-cols-[72px_1fr_auto] items-center gap-2 text-xs">
                    <span className="font-mono text-fg-muted">
                      {b.lo.toFixed(1)}–{b.hi.toFixed(1)}
                    </span>
                    <div className="relative h-3 rounded bg-surface-2" aria-hidden="true">
                      <div className="absolute inset-y-0 left-0 rounded bg-accent/40" style={{ width: `${(b.accuracy ?? 0) * 100}%` }} />
                      <div className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `${(b.mean_confidence ?? 0) * 100}%` }} />
                    </div>
                    <span className="font-mono">
                      {formatPct(b.accuracy)} right · conf {formatPct(b.mean_confidence)} · n {b.n}
                    </span>
                  </div>
                ))}
            </div>
            <p className="font-mono text-xs">
              ECE {cal.ece?.toFixed(3)} · Brier {cal.brier?.toFixed(3)} · n {cal.n}
              {cal.missing_confidence ? ` · ${cal.missing_confidence} verdicts had no confidence` : ""}
            </p>
            <p className="text-xs text-fg-muted">Bar = how often it was right; line = how sure it said it was. Line to the right of the bar = overconfident.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LengthCard({ m }: { m: ReliabilityMetrics }) {
  const rows: [string, keyof ReliabilityMetrics["length"]][] = [
    ["Caught failures", "tp"],
    ["Missed failures (false pass)", "fn"],
    ["False alarms (false fail)", "fp"],
    ["Agreed passes", "tn"],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Answer length (exploratory)</CardTitle>
        <CardDescription>Median response length in each cell. A hint at verbosity bias, not a controlled test.</CardDescription>
      </CardHeader>
      <CardContent>
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([label, k]) => (
              <tr key={k} className="border-t border-border first:border-0">
                <td className="py-1.5">{label}</td>
                <td className="py-1.5 text-right font-mono">{m.length[k].median_chars == null ? "—" : `${Math.round(m.length[k].median_chars!)} chars`}</td>
                <td className="py-1.5 pl-3 text-right font-mono text-xs text-fg-muted">n {m.length[k].n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function SelfJudgingCard({ m }: { m: ReliabilityMetrics }) {
  const { self, other } = m.self_judging;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Self-judging</CardTitle>
        <CardDescription>Cases where the judge graded its own model's answers.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {self.n === 0 ? (
          <p className="text-fg-muted">None in this scope: the judge always graded a different model.</p>
        ) : (
          <>
            <p>
              Own answers: agreement {formatPct(self.value)} (n {self.n})
            </p>
            <p>
              Other models: agreement {other.n ? formatPct(other.value) : "—"} (n {other.n})
            </p>
            <p className="text-xs text-warning">A model judging itself may favour its own style. With few labels this comparison is weak evidence.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
