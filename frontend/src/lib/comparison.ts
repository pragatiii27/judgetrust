import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { EvaluationConfig, Preflight, RunMetrics, RunSummary } from "./types";

export interface ComparisonConfig extends Omit<EvaluationConfig, "target_model"> {
  target_models: string[];
}

export interface ComparisonRow {
  id: string;
  name: string;
  created_at: string;
  models: string[];
  judge_model: string | null;
  dataset_name: string | null;
  status: string;
}

export interface FairnessCheck {
  status: "ok" | "warn" | "info";
  label: string;
  message: string;
}

export interface PairResult {
  a: string;
  b: string;
  n: number;
  both_pass: number;
  both_fail: number;
  only_a_passed: number;
  only_b_passed: number;
  mcnemar_p: number | null;
  verdict: "a_better" | "b_better" | "no_clear_difference" | "no_data";
  difference: number | null;
}

export interface ComparisonResults {
  id: string;
  name: string;
  description: string;
  created_at: string;
  status: string;
  judge_model: string | null;
  dataset: { name: string; version: number } | null;
  criteria: string[];
  models: {
    run: RunSummary;
    model: string;
    digest: string | null;
    parameter_size: string | null;
    quantization: string | null;
    family: string | null;
    metrics: RunMetrics;
  }[];
  pairs: PairResult[];
  fairness: FairnessCheck[];
  judge_reliability:
    | null
    | { checked: false }
    | {
        checked: true;
        evidence: string;
        n: number;
        false_pass_rate: { value: number | null; ci: [number, number] | null };
        false_fail_rate: { value: number | null; ci: [number, number] | null };
        agreement: { value: number | null };
      };
}

export const useComparisons = () =>
  useQuery({ queryKey: ["comparisons"], queryFn: () => api.get<ComparisonRow[]>("/api/comparisons") });

export function useComparison(id: string) {
  return useQuery({
    queryKey: ["comparison", id],
    queryFn: () => api.get<ComparisonResults>(`/api/comparisons/${id}`),
    // Keep the table current while runs execute; stop once they're done.
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.status) ? 3000 : false),
  });
}

export function useComparisonConfig(id: string | null) {
  return useQuery({
    queryKey: ["comparison", id, "config"],
    queryFn: () => api.get<ComparisonConfig>(`/api/comparisons/${id}/config`),
    enabled: !!id,
  });
}

export const useComparisonPreflight = () =>
  useMutation({ mutationFn: (cfg: ComparisonConfig) => api.post<Preflight>("/api/comparisons/preflight", cfg) });

export const useCreateComparison = () =>
  useMutation({ mutationFn: (cfg: ComparisonConfig) => api.post<{ id: string }>("/api/comparisons", cfg) });
