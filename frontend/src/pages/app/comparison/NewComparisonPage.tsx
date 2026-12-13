import { AlertTriangle, CheckCircle2, Info, Loader2, Play, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DatasetPicker } from "@/features/evaluations/wizard/DatasetPicker";
import { DEFAULT_CONFIG, criterionBlocker } from "@/features/evaluations/wizard/state";
import { ApiError } from "@/lib/api";
import { type ComparisonConfig, useComparisonConfig, useComparisonPreflight, useCreateComparison } from "@/lib/comparison";
import { useCriteria, useDatasets } from "@/lib/evalQueries";
import { formatBytes } from "@/lib/format";
import { useAppSettings, useOllamaStatus } from "@/lib/queries";
import type { Check, ThinkMode } from "@/lib/types";
import { cn } from "@/lib/utils";

const { target_model: _unused, ...base } = DEFAULT_CONFIG;
// Comparisons default to deterministic decoding so differences come from the models, not sampling luck.
const START: ComparisonConfig = { ...base, name: "", target_models: [], target: { ...base.target, temperature: 0, seed: 42 } };

const selectCls = "h-9 w-full rounded-md border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function NewComparisonPage() {
  const [params] = useSearchParams();
  const from = params.get("from");
  const navigate = useNavigate();
  const { data: status } = useOllamaStatus();
  const { data: settings } = useAppSettings();
  const { data: datasets } = useDatasets();
  const { data: criteria } = useCriteria();
  const { data: copy } = useComparisonConfig(from);
  const preflight = useComparisonPreflight();
  const create = useCreateComparison();
  const [cfg, setCfg] = useState<ComparisonConfig>(START);

  useEffect(() => {
    if (copy) setCfg({ ...START, ...copy, name: `${copy.name} (again)` });
  }, [copy]);
  useEffect(() => {
    if (!from && settings?.default_judge_model && !cfg.judge_model) setCfg((c) => ({ ...c, judge_model: settings.default_judge_model ?? "" }));
  }, [settings, from, cfg.judge_model]);

  const models = status?.models ?? [];
  const ds = datasets?.find((d) => d.latest?.id === cfg.dataset_version_id);
  const fields = ds?.latest?.fields ?? [];
  const set = (p: Partial<ComparisonConfig>) => {
    preflight.reset();
    setCfg((c) => ({ ...c, ...p }));
  };
  const toggleModel = (m: string) =>
    set({ target_models: cfg.target_models.includes(m) ? cfg.target_models.filter((x) => x !== m) : [...cfg.target_models, m].slice(0, 4) });

  const problem = !cfg.name.trim()
    ? "Give the comparison a name."
    : cfg.target_models.length < 2
      ? "Pick at least two models to compare."
      : !cfg.judge_model
        ? "Pick a judge model."
        : !cfg.dataset_version_id
          ? "Pick a dataset."
          : cfg.criteria.length === 0
            ? "Pick at least one criterion."
            : null;

  const start = () =>
    create.mutate(cfg, {
      onSuccess: (r) => navigate(`/app/comparison/${r.id}`),
    });

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader title="New comparison" description="Every model answers the same cases with the same settings, graded by the same judge." />

      <Card>
        <CardHeader>
          <CardTitle>Name</CardTitle>
        </CardHeader>
        <CardContent>
          <label htmlFor="cmp-name" className="sr-only">
            Name
          </label>
          <Input id="cmp-name" value={cfg.name} maxLength={200} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Small models on QA" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Models to compare</CardTitle>
          <CardDescription>Two to four. They run one after another, so only one is in memory at a time.</CardDescription>
        </CardHeader>
        <CardContent>
          {!status?.reachable ? (
            <p className="text-sm text-error">Ollama isn't reachable. Start it, then reload this page.</p>
          ) : (
            <div role="group" aria-label="Models to compare" className="grid gap-2 sm:grid-cols-2">
              {models.map((m) => {
                const on = cfg.target_models.includes(m.name);
                return (
                  <label key={m.name} className={cn("flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm", on ? "border-accent bg-accent/8" : "border-border")}>
                    <input type="checkbox" checked={on} onChange={() => toggleModel(m.name)} disabled={!on && cfg.target_models.length >= 4} className="accent-[var(--color-accent)]" />
                    <span className="font-mono">{m.name}</span>
                    <span className="ml-auto text-xs text-fg-muted">
                      {m.parameter_size} · {formatBytes(m.size_bytes)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Judge</CardTitle>
          <CardDescription>Best if it isn't one of the models being compared: a model may favour its own answers.</CardDescription>
        </CardHeader>
        <CardContent>
          <label htmlFor="cmp-judge" className="sr-only">
            Judge model
          </label>
          <select id="cmp-judge" className={selectCls} value={cfg.judge_model} onChange={(e) => set({ judge_model: e.target.value })}>
            <option value="">Choose a judge…</option>
            {models.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
                {cfg.target_models.includes(m.name) ? " (also being compared)" : ""}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dataset</CardTitle>
        </CardHeader>
        <CardContent>
          <DatasetPicker value={cfg.dataset_version_id} onChange={(v) => set({ dataset_version_id: v, criteria: [] })} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Criteria</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2">
          {criteria?.map((c) => {
            const blocked = ds?.latest ? criterionBlocker(c, fields) : "Pick a dataset first.";
            const on = cfg.criteria.includes(c.id);
            return (
              <label key={c.id} className={cn("flex gap-3 rounded-md border p-3 text-sm", on ? "border-accent bg-accent/8" : "border-border", blocked && "opacity-60")}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!!blocked}
                  onChange={() => set({ criteria: on ? cfg.criteria.filter((x) => x !== c.id) : [...cfg.criteria, c.id] })}
                  className="mt-0.5 accent-[var(--color-accent)]"
                />
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="block text-xs text-fg-muted">{blocked ?? c.description}</span>
                </span>
              </label>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Settings (the same for every model)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Num id="cmp-limit" label="Limit cases" value={cfg.execution.max_cases} placeholder="All" min={1} max={5000} onChange={(v) => set({ execution: { ...cfg.execution, max_cases: v } })} />
          <Num id="cmp-temp" label="Temperature" value={cfg.target.temperature} min={0} max={2} step={0.1} onChange={(v) => set({ target: { ...cfg.target, temperature: v ?? 0 } })} />
          <Num id="cmp-seed" label="Seed" value={cfg.target.seed} placeholder="None" min={0} onChange={(v) => set({ target: { ...cfg.target, seed: v } })} />
          <Num id="cmp-max" label="Max output tokens" value={cfg.target.max_tokens} min={1} max={8192} onChange={(v) => set({ target: { ...cfg.target, max_tokens: v ?? 512 } })} />
          <Num id="cmp-jmax" label="Judge max tokens" value={cfg.judge.max_tokens} min={64} max={4096} onChange={(v) => set({ judge: { ...cfg.judge, max_tokens: v ?? 512 } })} />
          <div className="grid gap-1">
            <label htmlFor="cmp-think" className="text-xs text-fg-muted">
              Thinking mode
            </label>
            <select id="cmp-think" className={selectCls} value={cfg.target.think} onChange={(e) => set({ target: { ...cfg.target, think: e.target.value as ThinkMode } })}>
              <option value="off">Off (recommended)</option>
              <option value="on">On</option>
              <option value="default">Model default</option>
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preflight</CardTitle>
          <CardDescription>Checks every model, the dataset and whether the comparison is fair.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {problem && <p className="text-sm text-warning">{problem}</p>}
          {preflight.data && <CheckList checks={preflight.data.checks} />}
          {preflight.error && <p className="text-sm text-error">{preflight.error.message}</p>}
          {create.error && <p className="text-sm text-error">{create.error instanceof ApiError ? create.error.message : String(create.error)}</p>}
          {preflight.data?.ok && preflight.data.model_calls != null && (
            <p className="text-sm">
              Ready: {preflight.data.case_count} cases per model, about <strong>{preflight.data.model_calls}</strong> model calls in total.
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => preflight.mutate(cfg)} disabled={!!problem || preflight.isPending}>
              {preflight.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Run checks
            </Button>
            <Button onClick={start} disabled={!preflight.data?.ok || create.isPending}>
              <Play className="size-4" aria-hidden="true" /> Start comparison
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function CheckList({ checks }: { checks: (Check | { id?: string; status: "ok" | "warn" | "fail" | "info"; label: string; message: string })[] }) {
  const icon = (s: string) =>
    s === "ok" ? (
      <CheckCircle2 className="size-5 text-success" />
    ) : s === "warn" ? (
      <AlertTriangle className="size-5 text-warning" />
    ) : s === "info" ? (
      <Info className="size-5 text-cyan" />
    ) : (
      <XCircle className="size-5 text-error" />
    );
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Checks">
      {checks.map((c, i) => (
        <li key={c.id ?? `${c.label}-${i}`} className="flex gap-3 p-3">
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
  );
}

function Num({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step,
  placeholder,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs text-fg-muted">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        value={value ?? ""}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
      />
    </div>
  );
}
