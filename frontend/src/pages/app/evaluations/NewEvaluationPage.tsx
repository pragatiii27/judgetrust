import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Loader2, Play, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DatasetPicker } from "@/features/evaluations/wizard/DatasetPicker";
import { ModelPicker } from "@/features/evaluations/wizard/ModelPicker";
import { DEFAULT_CONFIG, STEPS, type StepId, criterionBlocker, stepError } from "@/features/evaluations/wizard/state";
import { ApiError } from "@/lib/api";
import { useCreateEvaluation, useCriteria, useDatasets, usePreflight, useRunConfig } from "@/lib/evalQueries";
import { useAppSettings } from "@/lib/queries";
import type { Check, EvaluationConfig, ThinkMode } from "@/lib/types";
import { cn } from "@/lib/utils";

export function NewEvaluationPage() {
  const [params] = useSearchParams();
  const fromRun = params.get("from");
  const navigate = useNavigate();
  const [cfg, setCfg] = useState<EvaluationConfig>(DEFAULT_CONFIG);
  const [step, setStep] = useState<StepId>("info");
  const [visited, setVisited] = useState<Set<StepId>>(new Set(["info"]));
  const { data: datasets } = useDatasets();
  const { data: criteria } = useCriteria();
  const { data: settings } = useAppSettings();
  const source = useRunConfig(fromRun);
  const preflight = usePreflight();
  const create = useCreateEvaluation();

  // Prefill: from a run being duplicated, otherwise from the workspace's default models.
  useEffect(() => {
    if (source.data) setCfg({ ...source.data, name: `${source.data.name} (copy)` });
  }, [source.data]);
  useEffect(() => {
    if (fromRun || !settings) return;
    setCfg((c) => ({
      ...c,
      target_model: c.target_model || settings.default_target_model || "",
      judge_model: c.judge_model || settings.default_judge_model || "",
    }));
  }, [settings, fromRun]);

  const idx = STEPS.findIndex((s) => s.id === step);
  const err = stepError(step, cfg, datasets, criteria);
  const go = (s: StepId) => {
    setStep(s);
    setVisited((v) => new Set(v).add(s));
  };
  const firstInvalid = STEPS.find((s) => stepError(s.id, cfg, datasets, criteria));

  useEffect(() => {
    if (step === "preflight") preflight.mutate(cfg);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Partial<EvaluationConfig>) => {
    setCfg((c) => ({ ...c, ...patch }));
    preflight.reset();
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title={fromRun ? "Duplicate evaluation" : "New evaluation"}
        description="Every step is validated, and the server checks everything again before the run starts."
      />
      <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
        <nav aria-label="Wizard steps">
          <ol className="space-y-1">
            {STEPS.map((s, i) => {
              const invalid = visited.has(s.id) && s.id !== "preflight" && !!stepError(s.id, cfg, datasets, criteria);
              const reachable = i <= idx || visited.has(s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    disabled={!reachable}
                    onClick={() => go(s.id)}
                    aria-current={step === s.id ? "step" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm disabled:opacity-40",
                      step === s.id ? "bg-accent/12 font-medium text-accent-text" : "text-fg-muted hover:bg-surface-2",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
                        step === s.id ? "border-accent" : "border-border",
                        invalid && "border-warning text-warning",
                      )}
                    >
                      {i + 1}
                    </span>
                    {s.label}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="min-w-0 rounded-lg border border-border bg-surface p-6" aria-labelledby="step-title">
          <h2 id="step-title" className="mb-1 text-lg font-semibold">
            {STEPS[idx].label}
          </h2>
          <div className="mt-5">
            {step === "info" && <InfoStep cfg={cfg} update={update} />}
            {step === "target" && (
              <>
                <p className="mb-4 text-sm text-fg-muted">The model being evaluated. It answers every prompt in the dataset.</p>
                <ModelPicker role="target" value={cfg.target_model} other={cfg.judge_model} onChange={(m) => update({ target_model: m })} />
              </>
            )}
            {step === "judge" && (
              <>
                <p className="mb-4 text-sm text-fg-muted">
                  The model that grades each answer. A different model from the target avoids self-preference; low temperature keeps grading consistent.
                </p>
                <ModelPicker role="judge" value={cfg.judge_model} other={cfg.target_model} onChange={(m) => update({ judge_model: m })} />
                {cfg.judge_model && cfg.judge_model === cfg.target_model && (
                  <p className="mt-3 flex items-center gap-2 text-sm text-warning">
                    <AlertTriangle className="size-4" /> Same model as the target. Allowed, but its grades may be biased toward its own answers.
                  </p>
                )}
              </>
            )}
            {step === "dataset" && <DatasetPicker value={cfg.dataset_version_id} onChange={(v) => update({ dataset_version_id: v, criteria: [] })} />}
            {step === "criteria" && <CriteriaStep cfg={cfg} update={update} />}
            {step === "advanced" && <AdvancedStep cfg={cfg} setCfg={(c) => { setCfg(c); preflight.reset(); }} />}
            {step === "preflight" && (
              <PreflightStep
                checks={preflight.data?.checks}
                pending={preflight.isPending}
                error={preflight.error}
                summary={preflight.data}
                blocker={firstInvalid ? `${firstInvalid.label}: ${stepError(firstInvalid.id, cfg, datasets, criteria)}` : null}
                onRecheck={() => preflight.mutate(cfg)}
              />
            )}
          </div>

          {create.error && (
            <div role="alert" className="mt-4 rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error">
              {create.error.message}
              {create.error instanceof ApiError && Array.isArray(create.error.details) && (
                <ul className="mt-1 list-disc pl-5">
                  {(create.error.details as Check[]).map((c) => (
                    <li key={c.id}>{c.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-border pt-5">
            <Button variant="ghost" onClick={() => go(STEPS[idx - 1].id)} disabled={idx === 0}>
              <ArrowLeft /> Back
            </Button>
            {err && step !== "preflight" && visited.has(step) && <p className="text-sm text-fg-muted">{err}</p>}
            {step !== "preflight" ? (
              <Button onClick={() => go(STEPS[idx + 1].id)} disabled={!!err}>
                Next <ArrowRight />
              </Button>
            ) : (
              <Button
                onClick={() => create.mutate(cfg, { onSuccess: (run) => navigate(`/app/runs/${run.id}`) })}
                disabled={!preflight.data?.ok || preflight.isPending || create.isPending || !!firstInvalid}
              >
                {create.isPending ? <Loader2 className="animate-spin" /> : <Play />} Start evaluation
              </Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

type StepProps = { cfg: EvaluationConfig; update: (p: Partial<EvaluationConfig>) => void };

function InfoStep({ cfg, update }: StepProps) {
  const [tags, setTags] = useState(cfg.tags.join(", "));
  useEffect(() => setTags(cfg.tags.join(", ")), [cfg.tags]);
  return (
    <div className="max-w-xl space-y-4">
      <Field label="Name" htmlFor="exp-name">
        <Input id="exp-name" value={cfg.name} maxLength={200} onChange={(e) => update({ name: e.target.value })} placeholder="e.g. qwen2.5 3B on QA, judged by llama3.2" autoFocus />
      </Field>
      <Field label="Description" htmlFor="exp-desc" hint="Optional. What are you trying to learn?">
        <Textarea id="exp-desc" rows={3} value={cfg.description} maxLength={2000} onChange={(e) => update({ description: e.target.value })} />
      </Field>
      <Field label="Tags" htmlFor="exp-tags" hint="Optional, comma-separated.">
        <Input
          id="exp-tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          onBlur={() => update({ tags: [...new Set(tags.split(",").map((t) => t.trim()).filter(Boolean))].slice(0, 10) })}
        />
      </Field>
    </div>
  );
}

function CriteriaStep({ cfg, update }: StepProps) {
  const { data: criteria } = useCriteria();
  const { data: datasets } = useDatasets();
  const fields = datasets?.find((d) => d.latest?.id === cfg.dataset_version_id)?.latest?.fields ?? ["prompt"];
  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-muted">
        Each criterion is judged separately (one judge call per case per criterion). Dataset fields available: <span className="font-mono">{fields.join(", ")}</span>.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {criteria?.map((c) => {
          const blocker = criterionBlocker(c, fields);
          const on = cfg.criteria.includes(c.id);
          return (
            <label
              key={c.id}
              className={cn(
                "flex gap-3 rounded-lg border p-3",
                on ? "border-accent bg-accent/8" : "border-border",
                blocker ? "cursor-not-allowed opacity-55" : "cursor-pointer hover:bg-surface-2",
              )}
            >
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--accent)]"
                checked={on}
                disabled={!!blocker && !on}
                onChange={(e) => update({ criteria: e.target.checked ? [...cfg.criteria, c.id] : cfg.criteria.filter((x) => x !== c.id) })}
              />
              <span>
                <span className="block text-sm font-medium">{c.name}</span>
                <span className="block text-xs text-fg-muted">{c.description}</span>
                {blocker && <span className="mt-1 block text-xs text-warning">{blocker}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function NumberInput({ id, value, onChange, min, max, step, placeholder }: { id: string; value: number | null; onChange: (v: number | null) => void; min: number; max: number; step?: number; placeholder?: string }) {
  return (
    <Input
      id={id}
      type="number"
      className="h-9 font-mono"
      min={min}
      max={max}
      step={step ?? 1}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => {
        const v = e.target.value === "" ? null : Number(e.target.value);
        onChange(v === null || Number.isNaN(v) ? null : Math.min(max, Math.max(min, v)));
      }}
    />
  );
}

function AdvancedStep({ cfg, setCfg }: { cfg: EvaluationConfig; setCfg: (c: EvaluationConfig) => void }) {
  const [open, setOpen] = useState(false);
  const t = (p: Partial<EvaluationConfig["target"]>) => setCfg({ ...cfg, target: { ...cfg.target, ...p } });
  const j = (p: Partial<EvaluationConfig["judge"]>) => setCfg({ ...cfg, judge: { ...cfg.judge, ...p } });
  const x = (p: Partial<EvaluationConfig["execution"]>) => setCfg({ ...cfg, execution: { ...cfg.execution, ...p } });
  return (
    <div className="space-y-5">
      <div className="grid max-w-xl gap-4 sm:grid-cols-2">
        <Field label="Limit cases" htmlFor="max-cases" hint="Leave empty to run every row. Useful for a quick first pass on CPU.">
          <NumberInput id="max-cases" value={cfg.execution.max_cases} min={1} max={5000} placeholder="All rows" onChange={(v) => x({ max_cases: v })} />
        </Field>
        <Field label="Random seed" htmlFor="seed" hint="Optional. Makes sampling repeatable on the same model and Ollama version.">
          <NumberInput id="seed" value={cfg.target.seed} min={0} max={2147483647} placeholder="None" onChange={(v) => t({ seed: v })} />
        </Field>
      </div>

      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-2 text-sm font-medium text-accent-text">
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} /> Advanced model and execution settings
      </button>
      {open && (
        <div className="space-y-6">
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Target model</legend>
            <Field label="Temperature" htmlFor="t-temp">
              <NumberInput id="t-temp" value={cfg.target.temperature} min={0} max={2} step={0.1} onChange={(v) => t({ temperature: v ?? 0.7 })} />
            </Field>
            <Field label="Max output tokens" htmlFor="t-max">
              <NumberInput id="t-max" value={cfg.target.max_tokens} min={1} max={8192} onChange={(v) => t({ max_tokens: v ?? 512 })} />
            </Field>
            <Field label="Context length" htmlFor="t-ctx" hint="Empty = model default. Checked against the model's limit.">
              <NumberInput id="t-ctx" value={cfg.target.num_ctx} min={256} max={131072} placeholder="Default" onChange={(v) => t({ num_ctx: v })} />
            </Field>
            <Field label="Thinking mode" htmlFor="t-think" hint="For reasoning models (Qwen3, DeepSeek-R1…). Others ignore it.">
              <ThinkSelect id="t-think" value={cfg.target.think} onChange={(v) => t({ think: v })} />
            </Field>
            <Field label="System prompt" htmlFor="t-sys" className="sm:col-span-3" hint="Optional instructions sent before every prompt.">
              <Textarea id="t-sys" rows={2} maxLength={4000} value={cfg.target.system_prompt ?? ""} onChange={(e) => t({ system_prompt: e.target.value || null })} />
            </Field>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Judge model</legend>
            <Field label="Temperature" htmlFor="j-temp" hint="0 keeps grading as consistent as possible.">
              <NumberInput id="j-temp" value={cfg.judge.temperature} min={0} max={2} step={0.1} onChange={(v) => j({ temperature: v ?? 0 })} />
            </Field>
            <Field label="Max output tokens" htmlFor="j-max">
              <NumberInput id="j-max" value={cfg.judge.max_tokens} min={64} max={4096} onChange={(v) => j({ max_tokens: v ?? 512 })} />
            </Field>
            <Field label="Context length" htmlFor="j-ctx">
              <NumberInput id="j-ctx" value={cfg.judge.num_ctx} min={256} max={131072} placeholder="Default" onChange={(v) => j({ num_ctx: v })} />
            </Field>
            <Field label="Thinking mode" htmlFor="j-think" hint="Off keeps grading fast and inside the token limit.">
              <ThinkSelect id="j-think" value={cfg.judge.think} onChange={(v) => j({ think: v })} />
            </Field>
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Execution</legend>
            <Field label="Retries per call" htmlFor="x-retry" hint="Only for timeouts and connection drops.">
              <NumberInput id="x-retry" value={cfg.execution.max_retries} min={0} max={5} onChange={(v) => x({ max_retries: v ?? 2 })} />
            </Field>
            <Field label="Timeout per call (s)" htmlFor="x-timeout" hint="Max wait for output, including model load.">
              <NumberInput id="x-timeout" value={cfg.execution.timeout_s} min={10} max={3600} onChange={(v) => x({ timeout_s: v ?? 300 })} />
            </Field>
            <Field label="Batch size" htmlFor="x-batch" hint="Fixed at 1: on a CPU, models run one call at a time, so batching wouldn't make runs faster.">
              <Input id="x-batch" value="1" disabled className="h-9 font-mono" />
            </Field>
          </fieldset>
        </div>
      )}
    </div>
  );
}

function PreflightStep({
  checks,
  pending,
  error,
  summary,
  blocker,
  onRecheck,
}: {
  checks?: Check[];
  pending: boolean;
  error: Error | null;
  summary?: { case_count: number | null; model_calls: number | null; ok: boolean };
  blocker: string | null;
  onRecheck: () => void;
}) {
  const icon = (s: Check["status"]) =>
    s === "ok" ? <CheckCircle2 className="size-5 text-success" /> : s === "warn" ? <AlertTriangle className="size-5 text-warning" /> : <XCircle className="size-5 text-error" />;
  return (
    <div className="space-y-4">
      {blocker && <p className="rounded-md bg-warning/10 p-3 text-sm text-warning">Fix this first: {blocker}</p>}
      {pending && (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Loader2 className="size-4 animate-spin" /> Checking models, dataset and resources…
        </p>
      )}
      {error && <p className="text-sm text-error">{error.message}</p>}
      {checks && (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Preflight checks">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-3 p-3">
              <span aria-hidden="true">{icon(c.status)}</span>
              <div>
                <p className="text-sm font-medium">
                  {c.label} <span className="sr-only">({c.status})</span>
                </p>
                <p className="text-sm text-fg-muted">{c.message}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {summary?.ok && summary.case_count != null && (
        <p className="text-sm">
          Ready: <strong>{summary.case_count}</strong> cases, about <strong>{summary.model_calls}</strong> model calls (more if the judge needs a repair prompt). Calls run
          one at a time; you can leave this page and follow progress in the panel at the bottom right.
        </p>
      )}
      <Button variant="outline" size="sm" onClick={onRecheck} disabled={pending}>
        Run checks again
      </Button>
    </div>
  );
}

function ThinkSelect({ id, value, onChange }: { id: string; value: ThinkMode; onChange: (v: ThinkMode) => void }) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as ThinkMode)}
      className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <option value="off">Off — answer directly (recommended)</option>
      <option value="on">On — reason first (needs more tokens)</option>
      <option value="default">Model default</option>
    </select>
  );
}
