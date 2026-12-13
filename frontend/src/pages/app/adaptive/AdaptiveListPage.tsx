import { Loader2, Play, Radar } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DatasetPicker } from "@/features/evaluations/wizard/DatasetPicker";
import { DEFAULT_CONFIG, criterionBlocker } from "@/features/evaluations/wizard/state";
import { type AdaptiveConfig, type Strategy, useAdaptivePreflight, useStartStudy, useStudies } from "@/lib/adaptive";
import { useCriteria, useDatasets } from "@/lib/evalQueries";
import { timeAgo } from "@/lib/format";
import { useOllamaStatus } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { CheckList } from "@/pages/app/comparison/NewComparisonPage";

const selectCls = "h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const STRATS: { id: Strategy; label: string; help: string }[] = [
  { id: "fixed", label: "Fixed", help: "Dataset items in order, unchanged." },
  { id: "random", label: "Random", help: "Random item, random mutation." },
  { id: "adaptive", label: "Adaptive", help: "Mutates what already failed, favours mutations that work." },
];

export function AdaptiveListPage() {
  const { data: studies } = useStudies();
  const { data: status } = useOllamaStatus();
  const { data: datasets } = useDatasets();
  const { data: criteria } = useCriteria();
  const preflight = useAdaptivePreflight();
  const start = useStartStudy();
  const navigate = useNavigate();
  const [cfg, setCfg] = useState<AdaptiveConfig>({
    ...DEFAULT_CONFIG,
    name: "Failure discovery",
    target: { ...DEFAULT_CONFIG.target, temperature: 0, seed: 1 },
    budget: 20,
    round_size: 5,
    seed: 1,
    strategies: ["fixed", "random", "adaptive"],
  });
  const set = (p: Partial<AdaptiveConfig>) => {
    preflight.reset();
    setCfg((c) => ({ ...c, ...p }));
  };
  const models = status?.models ?? [];
  const ds = datasets?.find((d) => d.latest?.id === cfg.dataset_version_id);
  const problem = !cfg.target_model ? "Pick the model to test." : !cfg.judge_model ? "Pick a judge." : !cfg.dataset_version_id ? "Pick a dataset of seed items." : !cfg.criteria.length ? "Pick a criterion." : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader title="Adaptive Testing" description="Spend the same budget of model calls three ways and see which finds more failures, and how many a human confirms." />

      <Card>
        <CardHeader>
          <CardTitle>New study</CardTitle>
          <CardDescription>Every strategy starts from the same first round of dataset items and gets the same number of target calls.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="ad-name" label="Name">
              <Input id="ad-name" value={cfg.name} onChange={(e) => set({ name: e.target.value })} maxLength={200} />
            </Field>
            <Field id="ad-target" label="Model to test">
              <select id="ad-target" className={selectCls} value={cfg.target_model} onChange={(e) => set({ target_model: e.target.value })}>
                <option value="">Choose…</option>
                {models.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </Field>
            <Field id="ad-judge" label="Judge">
              <select id="ad-judge" className={selectCls} value={cfg.judge_model} onChange={(e) => set({ judge_model: e.target.value })}>
                <option value="">Choose…</option>
                {models.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1">
              <label htmlFor="ad-gen" className="text-xs text-fg-muted">
                Generator (optional)
              </label>
              <select id="ad-gen" className={selectCls} value={cfg.generator_model ?? ""} onChange={(e) => set({ generator_model: e.target.value || null })}>
                <option value="">None: templates only</option>
                {models.map((m) => (
                  <option key={m.name}>{m.name}</option>
                ))}
              </select>
            </div>
            <p className="self-end text-xs text-fg-muted sm:col-span-2">
              Adds a <strong>Model rewrite</strong> mutation: this model rewrites questions to be harder while keeping the same answer. Its calls are extra, not part of the budget.
              Rewrites can change the right answer by accident, so label their failures before trusting them.
            </p>
          </div>
          <div>
            <p className="mb-2 text-xs text-fg-muted">Seed items (dataset)</p>
            <DatasetPicker value={cfg.dataset_version_id} onChange={(v) => set({ dataset_version_id: v, criteria: [] })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field id="ad-crit" label="Criterion">
              <select id="ad-crit" className={selectCls} value={cfg.criteria[0] ?? ""} onChange={(e) => set({ criteria: e.target.value ? [e.target.value] : [] })}>
                <option value="">Choose…</option>
                {criteria?.map((c) => (
                  <option key={c.id} value={c.id} disabled={!ds?.latest || !!criterionBlocker(c, ds.latest.fields)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="ad-budget" label="Target calls per strategy">
              <Input id="ad-budget" type="number" min={5} max={300} value={cfg.budget} onChange={(e) => set({ budget: Math.max(5, Math.min(300, Number(e.target.value) || 5)) })} />
            </Field>
            <Field id="ad-round" label="Round size">
              <Input id="ad-round" type="number" min={1} max={20} value={cfg.round_size} onChange={(e) => set({ round_size: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
            </Field>
            <Field id="ad-seed" label="Random seed">
              <Input id="ad-seed" type="number" min={0} value={cfg.seed} onChange={(e) => set({ seed: Math.max(0, Number(e.target.value) || 0) })} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-2 text-xs text-fg-muted">Strategies</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {STRATS.map((s) => {
                const on = cfg.strategies.includes(s.id);
                return (
                  <label key={s.id} className={cn("flex gap-3 rounded-md border p-3 text-sm", on ? "border-accent bg-accent/8" : "border-border")}>
                    <input type="checkbox" checked={on} onChange={() => set({ strategies: on ? cfg.strategies.filter((x) => x !== s.id) : [...cfg.strategies, s.id] })} className="mt-0.5 accent-[var(--color-accent)]" />
                    <span>
                      <span className="font-medium">{s.label}</span>
                      <span className="block text-xs text-fg-muted">{s.help}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {problem && <p className="text-sm text-warning">{problem}</p>}
          {preflight.data && <CheckList checks={preflight.data.checks} />}
          {(preflight.error || start.error) && <p className="text-sm text-error">{(preflight.error || start.error)?.message}</p>}
          <div className="flex gap-2">
            <Button variant="outline" disabled={!!problem || preflight.isPending || !cfg.strategies.length} onClick={() => preflight.mutate(cfg)}>
              {preflight.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Run checks
            </Button>
            <Button disabled={!preflight.data?.ok || start.isPending} onClick={() => start.mutate(cfg, { onSuccess: (r) => navigate(`/app/adaptive/${r.id}`) })}>
              <Play className="size-4" aria-hidden="true" /> Start study
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Studies</CardTitle>
        </CardHeader>
        <CardContent>
          {!studies?.length ? (
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <Radar className="size-4" aria-hidden="true" /> None yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {studies.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <Link to={`/app/adaptive/${s.id}`} className="font-medium text-accent-text hover:underline">
                    {s.name}
                  </Link>
                  <span className="font-mono text-xs text-fg-muted">{s.target_model}</span>
                  <span className="text-fg-muted">
                    {s.strategies.map((st, i) => `${st}: ${s.failures[i]} failures (${s.statuses[i]})`).join(" · ")}
                  </span>
                  <span className="ml-auto text-fg-muted">{timeAgo(s.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs text-fg-muted">
        {label}
      </label>
      {children}
    </div>
  );
}
