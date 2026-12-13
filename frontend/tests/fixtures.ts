import type { CaseDetail, Criterion, Dataset, RunDetail, RunMetrics } from "@/lib/types";

export const MODELS_UP = {
  reachable: true,
  url: "http://127.0.0.1:11434",
  version: "0.13.0",
  models: [
    { name: "qwen2.5:3b", digest: "sha256:aaa", size_bytes: 1.9e9, modified_at: null, family: "qwen2", parameter_size: "3.1B", quantization: "Q4_K_M" },
    { name: "llama3.2:1b", digest: "sha256:bbb", size_bytes: 1.3e9, modified_at: null, family: "llama", parameter_size: "1.2B", quantization: "Q8_0" },
  ],
  error: null,
  checked_at: "2026-12-11T10:00:00Z",
};

export const CRITERIA: Criterion[] = [
  { id: "correctness", name: "Correctness", description: "Matches the reference.", requires_all: ["expected"], requires_any: [] },
  { id: "relevance", name: "Relevance", description: "On topic.", requires_all: [], requires_any: [] },
  { id: "faithfulness", name: "Faithfulness", description: "Supported by context.", requires_all: ["context"], requires_any: [] },
];

export const QA_DATASET: Dataset = {
  id: "d1",
  name: "Sample · Question answering",
  description: "",
  task_type: "question_answering",
  is_sample: true,
  created_at: "2026-12-11T10:00:00Z",
  runs_using: 0,
  latest: {
    id: "v1",
    version: 1,
    checksum_sha256: "abc123abc123abc123",
    source_filename: null,
    source_format: "sample",
    column_mapping: { prompt: "prompt", expected: "expected", context: null, metadata: [] },
    columns: ["prompt", "expected"],
    row_count: 10,
    fields: ["prompt", "expected"],
    created_at: "2026-12-11T10:00:00Z",
  },
};

const counts = { pass: 6, fail: 3, indeterminate: 1, error: 0, skipped: 0, pending: 0 };

export const RUN: RunDetail = {
  id: "r1",
  experiment_id: "e1",
  experiment_name: "QA check",
  run_number: 1,
  parent_run_id: null,
  status: "completed",
  phase: null,
  target_model: "qwen2.5:3b",
  judge_model: "llama3.2:1b",
  dataset_name: "Sample · Question answering",
  criteria: ["correctness"],
  total_cases: 10,
  done_cases: 10,
  counts,
  error: null,
  created_at: "2026-12-11T10:00:00Z",
  started_at: "2026-12-11T10:00:01Z",
  finished_at: "2026-12-11T10:05:00Z",
  elapsed_s: 299,
  description: "",
  tags: [],
  activity: null,
  sibling_runs: [{ id: "r1", run_number: 1, status: "completed", parent_run_id: null, created_at: "2026-12-11T10:00:00Z" }],
  config: {
    target_model: { name: "qwen2.5:3b", digest: "sha256:aaa", parameter_size: "3.1B", quantization: "Q4_K_M" },
    judge_model: { name: "llama3.2:1b", digest: "sha256:bbb", parameter_size: "1.2B", quantization: "Q8_0" },
    dataset: { name: "Sample · Question answering", version: 1, is_sample: true, checksum_sha256: "abc123abc123", row_count: 10 },
    criteria: ["correctness"],
    target: { temperature: 0.7, max_tokens: 512, num_ctx: null, seed: null, system_prompt: null, think: "off" },
    judge: { temperature: 0, max_tokens: 512, think: "off" },
    execution: { max_retries: 2, timeout_s: 300 },
    case_count: 10,
    prompt_template_version: "judge-v1",
    ollama_version: "0.13.0",
  },
};

export const METRICS: RunMetrics = {
  cases: counts,
  case_pass_rate: 6 / 9,
  case_pass_rate_ci95: [0.354, 0.879],
  n_determinate_cases: 9,
  criteria: [{ criterion: "correctness", pass: 6, fail: 3, indeterminate: 1, error: 0, n_determinate: 9, pass_rate: 6 / 9, pass_rate_ci95: [0.354, 0.879] }],
  latency: { target: { n: 10, mean_ms: 4200, median_ms: 4000, p95_ms: 6100, max_ms: 6500 }, judge: null },
  tokens_per_s: { target: 11.2, judge: null },
  calls: { target: 10, judge: 11, failed: 0 },
  judge_parsing: { total: 10, ok: 8, repaired: 1, failed: 1, call_error: 0 },
  self_reported_confidence: { n: 9, mean: 0.82, histogram: [0, 0, 1, 3, 5], note: "Self-reported by the judge model. Not a calibrated probability." },
};

export const CASE: CaseDetail = {
  id: "c2",
  run_id: "r1",
  idx: 1,
  prompt: "How many sides does a hexagon have?",
  expected: "6",
  context: null,
  metadata: { topic: "math" },
  status: "done",
  verdict: "pass",
  target_output: "A hexagon has 6 sides.",
  error: null,
  judgements: [{ criterion: "correctness", verdict: "pass", rationale: "Matches the reference.", confidence: 0.9, confidence_source: "self_reported", token_confidence: 0.73, parse_status: "ok", response_id: "m2" }],
  responses: [
    {
      id: "m1",
      role: "target",
      criterion: null,
      attempt: 1,
      model: "qwen2.5:3b",
      model_digest: "sha256:aaa",
      request: { messages: [{ role: "user", content: "How many sides does a hexagon have?" }], options: { temperature: 0.7 }, format: null },
      text: "A hexagon has 6 sides.",
      thinking: null,
      done_reason: "stop",
      prompt_tokens: 20,
      output_tokens: 8,
      latency_ms: 3900,
      load_ms: 100,
      eval_ms: 700,
      error: null,
      created_at: "2026-12-11T10:00:05Z",
    },
  ],
  prev_id: "c1",
  next_id: "c3",
};
