import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "./api";

// ---------- types (mirror backend app/services/reliability_service.py) ----------

export type HumanVerdict = "pass" | "fail" | "uncertain";

export interface ReliabilityScope {
  judge_model?: string;
  criterion?: string;
  run_id?: string;
}

export interface ScopeOption {
  judge_model: string;
  judged: number;
  labeled: number;
  criteria: { id: string; name: string; description: string; judged: number; labeled: number }[];
}

export interface CriterionInfo {
  id: string;
  name: string;
  description: string;
}

/** What you see while labeling. The backend never includes the judge's output here. */
export interface QueueItem {
  test_case_id: string;
  criterion: CriterionInfo;
  run_id: string;
  run_label: string;
  case_idx: number;
  prompt: string;
  expected: string | null;
  context: string | null;
  response: string | null;
  is_recheck: boolean;
}

/** random: a fair sample, used for the metrics. targeted: likely judge mistakes first, reported apart. */
export type QueueStrategy = "random" | "targeted" | "overlap";

export interface QueueState {
  item: QueueItem | null;
  remaining: number;
  labeled: number;
  total: number;
  strategy?: QueueStrategy;
  /** targeted only: why this item was picked (never which way the judge decided). */
  reason?: string;
  /** targeted only: how many unlabeled items have an uncertainty signal. */
  flagged?: number;
}

export interface JudgeInfo {
  verdict: string;
  rationale: string | null;
  confidence: number | null;
  confidence_source: string;
  token_confidence?: number | null;
  model: string;
}

export interface Annotation {
  id: string;
  test_case_id: string;
  criterion: string;
  verdict: HumanVerdict;
  notes: string;
  blinded: boolean;
  is_recheck: boolean;
  created_at: string;
  updated_at: string;
}

export interface SubmitResult {
  annotation: Annotation;
  judge: JudgeInfo;
  agreed: boolean | null;
  first_label: Annotation | null;
}

export interface Proportion {
  value: number | null;
  ci: [number, number] | null;
  k: number;
  n: number;
}

export type EvidenceState = "insufficient" | "limited" | "adequate";

export interface ReliabilityMetrics {
  scope: { judge_model: string; criterion: string | null; run_id: string | null };
  positive_class: "fail";
  include_unblinded: boolean;
  counts: {
    labeled: number;
    human_uncertain: number;
    judge_undecided: number;
    unblinded_excluded: number;
    targeted_excluded?: number;
    used: number;
  };
  /** Labels from the targeted queue: not a fair sample, so only the judge errors found are reported. */
  targeted?: { n: number; false_pass: number; false_fail: number };
  confusion: { tp: number; fp: number; fn: number; tn: number; n: number };
  evidence: { state: EvidenceState; reasons: string[]; human_fail: number; human_pass: number };
  metrics: {
    agreement: Proportion;
    precision: Proportion;
    recall: Proportion;
    specificity: Proportion;
    npv: Proportion;
    false_pass_rate: Proportion;
    false_fail_rate: Proportion;
    f1: { value: number | null; ci: [number, number] | null };
  };
  kappa: {
    value: number | null;
    ci: [number, number] | null;
    se: number | null;
    pabak: number | null;
    prevalence_index: number | null;
    bias_index: number | null;
    notes: string[];
  };
  leniency: {
    false_passes: number;
    false_fails: number;
    direction: "lenient" | "strict" | "balanced";
    mcnemar_p: number | null;
    significant: boolean;
    human_fail_rate: Proportion;
    judge_fail_rate: Proportion;
  };
  judge_undecided: Proportion;
  by_criterion: { criterion: CriterionInfo; n: number; agreement: Proportion; kappa: number | null; evidence: EvidenceState }[];
  calibration: {
    available: boolean;
    source: string;
    reason?: string;
    n?: number;
    bins?: { lo: number; hi: number; n: number; mean_confidence: number | null; accuracy: number | null }[];
    ece?: number | null;
    brier?: number | null;
    mean_confidence?: number | null;
    accuracy?: number | null;
    missing_confidence?: number;
  };
  length: Record<"tp" | "fp" | "fn" | "tn", { n: number; median_chars: number | null }>;
  self_judging: { self: Proportion; other: Proportion };
}

export interface Disagreement {
  kind: "false_pass" | "false_fail";
  test_case_id: string;
  run_id: string;
  run_label: string;
  case_idx: number;
  criterion: CriterionInfo;
  prompt: string;
  response_chars: number;
  human: string;
  human_notes: string;
  judge: string;
  judge_rationale: string | null;
}

export interface Consistency {
  n: number;
  agreement: Proportion;
  kappa: { value: number | null; ci: [number, number] | null; pabak: number | null };
  uncertain: number;
  changed: { test_case_id: string; run_id: string; criterion: CriterionInfo; prompt: string; first: string; again: string }[];
  pending: number;
  enough: boolean;
}

// ---------- queries ----------

const scopeQs = (s: ReliabilityScope, extra: Record<string, string | undefined> = {}) =>
  qs({ judge_model: s.judge_model ?? "", criterion: s.criterion ?? "", run_id: s.run_id ?? "", ...extra });

export const rk = {
  all: ["reliability"] as const,
  scopes: ["reliability", "scopes"] as const,
  queue: (s: ReliabilityScope, mode: string, strategy: string = "random") =>
    ["reliability", "queue", s, mode, strategy] as const,
  metrics: (s: ReliabilityScope, o: object) => ["reliability", "metrics", s, o] as const,
  disagreements: (s: ReliabilityScope, kind: string) => ["reliability", "disagreements", s, kind] as const,
  consistency: (s: ReliabilityScope) => ["reliability", "consistency", s] as const,
};

export const useScopes = () => useQuery({ queryKey: rk.scopes, queryFn: () => api.get<ScopeOption[]>("/api/reliability/scopes") });

export function useQueue(scope: ReliabilityScope, mode: "label" | "recheck", strategy: QueueStrategy = "random") {
  return useQuery({
    queryKey: rk.queue(scope, mode, strategy),
    queryFn: () =>
      api.get<QueueState>(
        `/api/reliability/queue${scopeQs(scope, { mode, strategy: strategy === "random" ? undefined : strategy })}`,
      ),
    // Never refetch behind the person's back: the item on screen must stay put while they label it.
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Which confidence to check calibration with: none, what the judge says, or its token probability. */
export type CalibrationSource = "" | "self_reported" | "token_probability";

export function useReliabilityMetrics(scope: ReliabilityScope, opts: { includeUnblinded: boolean; calibration: CalibrationSource }, enabled = true) {
  return useQuery({
    queryKey: rk.metrics(scope, opts),
    queryFn: () =>
      api.get<ReliabilityMetrics>(
        `/api/reliability/metrics${scopeQs(scope, {
          include_unblinded: opts.includeUnblinded ? "true" : undefined,
          confidence: opts.calibration || undefined,
        })}`,
      ),
    enabled,
  });
}

export function useDisagreements(scope: ReliabilityScope, kind: string) {
  return useQuery({
    queryKey: rk.disagreements(scope, kind),
    queryFn: () => api.get<Disagreement[]>(`/api/reliability/disagreements${scopeQs(scope, { kind })}`),
  });
}

export function useConsistency(scope: ReliabilityScope) {
  return useQuery({ queryKey: rk.consistency(scope), queryFn: () => api.get<Consistency>(`/api/reliability/consistency${scopeQs(scope)}`) });
}

export function useSubmitLabel() {
  return useMutation({
    mutationFn: (b: { test_case_id: string; criterion: string; verdict: HumanVerdict; notes: string; selection?: "random" | "targeted" }) =>
      api.post<SubmitResult>("/api/reliability/annotations", b),
  });
}

export function useRevealJudge() {
  return useMutation({
    mutationFn: (b: { test_case_id: string; criterion: string }) => api.post<JudgeInfo>("/api/reliability/reveal", b),
  });
}

export function useDeleteLabel() {
  return useMutation({ mutationFn: (id: string) => api.delete<void>(`/api/reliability/annotations/${id}`) });
}

export function useCreateRechecks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: ReliabilityScope & { n: number }) =>
      api.post<{ created: number; available: number }>("/api/reliability/recheck", {
        n: b.n,
        judge_model: b.judge_model ?? "",
        criterion: b.criterion ?? "",
        run_id: b.run_id ?? "",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: rk.all }),
  });
}

/** Call after labeling so every Lab view refreshes (but not mid-item). */
export function useRefreshReliability() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: rk.all });
}

// ---------- judge-bias experiments ----------

export type BiasKind = "verbosity" | "position" | "cross_check";

export interface BiasConfig {
  name: string;
  kind: BiasKind;
  judge_model: string;
  source_id: string;
  criterion: string;
  max_items: number;
}

export interface BiasRow {
  id: string;
  experiment_name: string;
  status: string;
  created_at: string;
  judge_model: string;
  bias: { kind: BiasKind; criterion: string; source: string };
  done_cases: number;
  total_cases: number;
}

export interface BiasResults {
  run: { id: string; status: string; experiment_name: string; judge_model: string; done_cases: number; total_cases: number };
  kind: BiasKind;
  criterion: string;
  source: string;
  summary: {
    // cross-check
    agree?: number;
    both_pass?: number;
    both_fail?: number;
    first_only_pass?: number;
    second_only_pass?: number;
    agreement?: { value: number | null; ci: [number, number] | null };
    kappa?: { value: number | null; ci: [number, number] | null } | null;
    first_more_lenient?: boolean;
    second_more_lenient?: boolean;
    first_judge?: string | null;
    n: number;
    // verbosity
    unchanged?: number;
    flipped_to_pass?: number;
    flipped_to_fail?: number;
    flip_rate?: { value: number | null; ci: [number, number] | null };
    mcnemar_p?: number | null;
    favours_longer?: boolean;
    favours_shorter?: boolean;
    // position
    consistent?: number;
    position?: number;
    inconclusive?: number;
    first_slot?: number;
    second_slot?: number;
    position_rate?: { value: number | null; ci: [number, number] | null };
    slot_p?: number | null;
    favours_first?: boolean;
    favours_second?: boolean;
    undecided?: number;
  };
  items: Record<string, unknown>[];
}

export const useBiasTests = () => useQuery({ queryKey: ["bias"], queryFn: () => api.get<BiasRow[]>("/api/bias") });

export function useBiasResults(id: string | null) {
  return useQuery({
    queryKey: ["bias", id],
    queryFn: () => api.get<BiasResults>(`/api/bias/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.run.status) ? 2500 : false),
  });
}

export const useBiasPreflight = () =>
  useMutation({ mutationFn: (c: BiasConfig) => api.post<import("./types").Preflight>("/api/bias/preflight", c) });

export function useStartBias() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (c: BiasConfig) => api.post<{ id: string }>("/api/bias", c), onSuccess: () => qc.invalidateQueries({ queryKey: ["bias"] }) });
}
