export interface Workspace {
  id: string;
  name: string;
}

export interface User {
  id: string;
  email: string;
  display_name: string;
  workspace: Workspace;
}

export interface InstalledModel {
  name: string;
  digest: string | null;
  size_bytes: number | null;
  modified_at: string | null;
  family: string | null;
  parameter_size: string | null;
  quantization: string | null;
}

export interface OllamaStatus {
  reachable: boolean;
  url: string;
  version: string | null;
  models: InstalledModel[];
  error: string | null;
  checked_at: string;
}

export type ThemeChoice = "light" | "dark" | "system";

export interface AppSettings {
  theme: ThemeChoice;
  palette?: import("./palettes").PaletteId;
  reduced_motion: boolean;
  render_3d: "high" | "low" | "off";
  default_target_model: string | null;
  default_judge_model: string | null;
}

// ---------- Phase 4: datasets & evaluations ----------

export interface DatasetVersion {
  id: string;
  version: number;
  checksum_sha256: string;
  source_filename: string | null;
  source_format: string;
  column_mapping: ColumnMapping;
  columns: string[];
  row_count: number;
  fields: ("prompt" | "expected" | "context")[];
  created_at: string;
}

export interface Dataset {
  id: string;
  name: string;
  description: string;
  task_type: string;
  is_sample: boolean;
  created_at: string;
  latest: DatasetVersion | null;
  runs_using: number;
}

export interface ColumnMapping {
  prompt: string | null;
  expected: string | null;
  context: string | null;
  metadata: string[];
}

export interface DatasetPreview {
  format: string;
  columns: string[];
  row_count: number;
  sample_rows: Record<string, string | null>[];
  suggested_mapping: ColumnMapping;
  warnings: string[];
}

export interface DatasetItem {
  id: string;
  idx: number;
  prompt: string;
  expected: string | null;
  context: string | null;
  metadata: Record<string, unknown>;
}

export interface Criterion {
  id: string;
  name: string;
  description: string;
  requires_all: string[];
  requires_any: string[];
}

/** Reasoning ("thinking") mode for models that support it. Ignored by other models. */
export type ThinkMode = "off" | "on" | "default";

export interface EvaluationConfig {
  name: string;
  description: string;
  tags: string[];
  target_model: string;
  judge_model: string;
  dataset_version_id: string;
  criteria: string[];
  target: { temperature: number; max_tokens: number; num_ctx: number | null; seed: number | null; system_prompt: string | null; think: ThinkMode };
  judge: { temperature: number; max_tokens: number; num_ctx: number | null; think: ThinkMode };
  execution: { max_cases: number | null; max_retries: number; timeout_s: number };
}

export interface Check {
  id: string;
  label: string;
  status: "ok" | "warn" | "fail";
  message: string;
}

export interface Preflight {
  ok: boolean;
  checks: Check[];
  case_count: number | null;
  model_calls: number | null;
}

export type RunStatus = "queued" | "running" | "paused" | "completed" | "failed" | "cancelled" | "interrupted";
export type Verdict = "pass" | "fail" | "indeterminate" | "error" | "skipped";

export interface RunSummary {
  id: string;
  kind?: "evaluation" | "comparison" | "security" | "adaptive" | "bias";
  experiment_id: string;
  experiment_name: string;
  description?: string;
  run_number: number;
  is_baseline?: boolean;
  parent_run_id: string | null;
  status: RunStatus;
  phase: "target" | "judge" | null;
  target_model: string;
  judge_model: string;
  dataset_name: string;
  criteria: string[];
  total_cases: number;
  done_cases: number;
  counts: Record<Verdict | "pending", number>;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  elapsed_s: number;
}

export interface RunDetail extends RunSummary {
  // Frozen run configuration snapshot (see backend evaluation_service.preflight).
  config: Record<string, any>; // eslint-disable-line
  description: string;
  tags: string[];
  activity: { case_idx: number | null; operation: string; since: string } | null;
  sibling_runs: { id: string; run_number: number; status: RunStatus; parent_run_id: string | null; created_at: string }[];
}

export interface ExperimentRow {
  id: string;
  name: string;
  description: string;
  tags: string[];
  created_at: string;
  run_count: number;
  latest_run: RunSummary;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface CaseRow {
  id: string;
  idx: number;
  prompt: string;
  status: string;
  verdict: Verdict | null;
  criteria: Record<string, string>;
  target_latency_ms: number | null;
  error: string | null;
}

export interface ModelResponseRec {
  id: string;
  role: "target" | "judge" | "judge_repair";
  criterion: string | null;
  attempt: number;
  model: string;
  model_digest: string | null;
  request: { messages: { role: string; content: string }[]; options: Record<string, unknown>; format: unknown; think?: boolean | null };
  text: string | null;
  /** Hidden reasoning from thinking models, kept separate from the answer. */
  thinking: string | null;
  /** "stop" = finished normally, "length" = hit the max output tokens. */
  done_reason: string | null;
  prompt_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number | null;
  load_ms: number | null;
  eval_ms: number | null;
  error: string | null;
  created_at: string;
}

export interface Judgement {
  criterion: string;
  verdict: "pass" | "fail" | "indeterminate" | "error";
  rationale: string | null;
  confidence: number | null;
  confidence_source: string;
  /** P(written verdict) / (P(pass) + P(fail)) from the judge's tokens; null without Ollama 0.12.11+. */
  token_confidence?: number | null;
  parse_status: "ok" | "repaired" | "failed" | "error";
  response_id: string | null;
}

export interface CaseDetail {
  id: string;
  run_id: string;
  idx: number;
  prompt: string;
  expected: string | null;
  context: string | null;
  metadata: Record<string, unknown>;
  status: string;
  verdict: Verdict | null;
  target_output: string | null;
  error: string | null;
  judgements: Judgement[];
  responses: ModelResponseRec[];
  /** Your own labels for this case. Read-only here; labeling happens blind in the Reliability Lab. */
  human_labels?: { id: string; criterion: string; verdict: "pass" | "fail" | "uncertain"; notes: string; blinded: boolean; is_recheck: boolean }[];
  prev_id: string | null;
  next_id: string | null;
}

export interface LogEntry {
  id?: string;
  ts: string;
  level: "info" | "warning" | "error";
  message: string;
}

export interface LatencyStats {
  n: number;
  mean_ms: number;
  median_ms: number;
  p95_ms: number;
  max_ms: number;
}

export interface RunMetrics {
  cases: Record<Verdict | "pending", number>;
  case_pass_rate: number | null;
  case_pass_rate_ci95: [number, number] | null;
  n_determinate_cases: number;
  criteria: {
    criterion: string;
    pass: number;
    fail: number;
    indeterminate: number;
    error: number;
    n_determinate: number;
    pass_rate: number | null;
    pass_rate_ci95: [number, number] | null;
  }[];
  latency: { target: LatencyStats | null; judge: LatencyStats | null };
  tokens_per_s: { target: number | null; judge: number | null };
  calls: { target: number; judge: number; failed: number };
  judge_parsing: { total: number; ok: number; repaired: number; failed: number; call_error: number };
  self_reported_confidence: { n: number; mean: number | null; histogram: number[]; note: string };
}

export interface OverviewStats {
  experiments: number;
  datasets: number;
  runs_by_status: Partial<Record<RunStatus, number>>;
  cases_by_verdict: Partial<Record<Verdict, number>>;
  cases_processed: number;
  recent_runs: { id: string; experiment_name: string; run_number: number; status: RunStatus; created_at: string; finished_at: string | null }[];
}
