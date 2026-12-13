import type { Criterion, Dataset, EvaluationConfig } from "@/lib/types";

export const DEFAULT_CONFIG: EvaluationConfig = {
  name: "",
  description: "",
  tags: [],
  target_model: "",
  judge_model: "",
  dataset_version_id: "",
  criteria: [],
  target: { temperature: 0.7, max_tokens: 512, num_ctx: null, seed: null, system_prompt: null, think: "off" },
  judge: { temperature: 0, max_tokens: 512, num_ctx: null, think: "off" },
  execution: { max_cases: null, max_retries: 2, timeout_s: 300 },
};

export const STEPS = [
  { id: "info", label: "Experiment" },
  { id: "target", label: "Target model" },
  { id: "judge", label: "Judge model" },
  { id: "dataset", label: "Dataset" },
  { id: "criteria", label: "Criteria" },
  { id: "advanced", label: "Settings" },
  { id: "preflight", label: "Preflight" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

/** Mirrors the backend's Criterion.missing(): explains why a criterion can't be used, or null. */
export function criterionBlocker(c: Criterion, fields: string[]): string | null {
  const missing = c.requires_all.find((f) => !fields.includes(f));
  if (missing) return `Needs a mapped “${missing}” column.`;
  if (c.requires_any.length && !c.requires_any.some((f) => fields.includes(f)))
    return `Needs at least one of: ${c.requires_any.join(", ")}.`;
  return null;
}

export function stepError(step: StepId, cfg: EvaluationConfig, datasets: Dataset[] | undefined, criteria: Criterion[] | undefined): string | null {
  switch (step) {
    case "info":
      return cfg.name.trim() ? null : "Give the experiment a name.";
    case "target":
      return cfg.target_model ? null : "Choose a target model.";
    case "judge":
      return cfg.judge_model ? null : "Choose a judge model.";
    case "dataset":
      return cfg.dataset_version_id ? null : "Choose a dataset.";
    case "criteria": {
      if (!cfg.criteria.length) return "Choose at least one criterion.";
      const ds = datasets?.find((d) => d.latest?.id === cfg.dataset_version_id);
      const bad = cfg.criteria
        .map((id) => criteria?.find((c) => c.id === id))
        .filter((c) => c && ds?.latest && criterionBlocker(c, ds.latest.fields));
      return bad.length ? `${bad.map((c) => c!.name).join(", ")} can't be computed from this dataset.` : null;
    }
    default:
      return null;
  }
}
