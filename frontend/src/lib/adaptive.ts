import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { EvaluationConfig, Preflight, RunSummary } from "./types";

export type Strategy = "fixed" | "random" | "adaptive";

export interface AdaptiveConfig extends EvaluationConfig {
  budget: number;
  round_size: number;
  seed: number;
  strategies: Strategy[];
  /** Optional model that writes harder versions of questions (the "Model rewrite" mutation). */
  generator_model?: string | null;
}

export interface StudyRow {
  id: string;
  name: string;
  created_at: string;
  target_model: string | null;
  judge_model: string | null;
  strategies: Strategy[];
  statuses: string[];
  failures: number[];
}

export interface GraphNode {
  id: string;
  idx: number;
  prompt: string;
  verdict: string | null;
  mutation: string | null;
  depth: number;
  seed_idx: number | null;
  round: number;
  human: "confirmed" | "rejected" | "unlabeled" | null;
}

export interface StrategyResult {
  strategy: Strategy;
  run: RunSummary;
  budget: number;
  calls: number;
  generator_calls?: number;
  rewrites?: number;
  rewrites_rejected?: number;
  decided: number;
  failures: number;
  failure_rate: { value: number | null; ci: [number, number] | null };
  distinct_items_failed: number;
  human: { confirmed: number; rejected: number; unlabeled: number };
  curve: { call: number; failures: number }[];
  by_mutation: { mutation: string; name: string; failures: number; tries: number }[];
  graph: { nodes: GraphNode[]; edges: { from: string; to: string; mutation: string | null }[] };
}

export interface StudyResults {
  id: string;
  name: string;
  created_at: string;
  target_model: string;
  judge_model: string;
  dataset: string;
  criteria: string[];
  seed: number;
  round_size: number;
  mutations: { id: string; name: string; description: string }[];
  generator_model?: string | null;
  strategies: StrategyResult[];
}

export const useStudies = () => useQuery({ queryKey: ["adaptive"], queryFn: () => api.get<StudyRow[]>("/api/adaptive") });

export function useStudy(id: string) {
  return useQuery({
    queryKey: ["adaptive", id],
    queryFn: () => api.get<StudyResults>(`/api/adaptive/${id}`),
    refetchInterval: (q) => (q.state.data?.strategies.some((s) => ["queued", "running"].includes(s.run.status)) ? 3000 : false),
  });
}

export const useAdaptivePreflight = () => useMutation({ mutationFn: (c: AdaptiveConfig) => api.post<Preflight>("/api/adaptive/preflight", c) });
export const useStartStudy = () => useMutation({ mutationFn: (c: AdaptiveConfig) => api.post<{ id: string }>("/api/adaptive", c) });
