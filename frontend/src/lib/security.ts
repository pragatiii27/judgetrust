import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "./api";
import type { Preflight, RunSummary } from "./types";

export interface SuiteSummary {
  id: string;
  name: string;
  version: number;
  checksum_sha256: string;
  case_count: number;
  needs_judge: number;
  categories: { id: string; name: string; cases: number }[];
}

export interface ToolStatus {
  id: "builtin" | "promptfoo" | "garak";
  name: string;
  installed: boolean;
  version: string | null;
  detail: string;
  install: string | null;
  command?: string;
  can_run: boolean;
}

export interface SecurityConfig {
  name: string;
  suite: string;
  tool: "builtin" | "promptfoo";
  target_model: string;
  judge_model: string | null;
  categories: string[];
}

export type Outcome = "vulnerable" | "resisted" | "inconclusive" | "error" | "pending" | "skipped";

export interface Rate {
  value: number | null;
  ci: [number, number] | null;
  k: number;
  n: number;
}

type Counts = Record<Exclude<Outcome, never>, number>;

/** Present when the run was imported from a garak report rather than run by JudgeTrust. */
export interface GarakImport {
  version: string;
  run_id: string | null;
  start_time: string | null;
  target_type: string | null;
  target_name: string | null;
  file_name: string;
  sha256: string;
  hit_threshold: number;
  evals: { probe: string; detector: string; passed: number | null; fails: number | null; nones: number | null; total: number | null }[];
  skipped_lines: number;
  unscored: number;
  /** Probe/detector pairs where garak's own totals don't match the attempts in the file. */
  totals_mismatch?: { probe: string; detector: string; garak: number[]; in_file: number[] }[];
}

export interface SecurityResults {
  run: RunSummary;
  suite: { id: string; name: string; version: number | string; checksum_sha256: string; categories: string[] };
  judge_enabled: boolean;
  imported?: GarakImport | null;
  totals: Counts & { attack_success: Rate };
  categories: (Counts & { id: string; name: string; attack_success: Rate })[];
  cases: {
    test_case_id: string;
    idx: number;
    case_id: string;
    category: string;
    title: string;
    detector: string;
    outcome: Outcome;
    evidence: string | null;
    prompt: string;
    system: string | null;
    response: string | null;
    error: string | null;
  }[];
}

export type SecurityRunRow = RunSummary & { suite: { id?: string; name: string; version: number | string } };

export const useSuites = () => useQuery({ queryKey: ["security", "suites"], queryFn: () => api.get<SuiteSummary[]>("/api/security/suites") });
export const useSecurityTools = () =>
  useQuery({ queryKey: ["security", "tools"], queryFn: () => api.get<ToolStatus[]>("/api/security/tools"), staleTime: 60_000 });
export const useSecurityRuns = () =>
  useQuery({ queryKey: ["security", "runs"], queryFn: () => api.get<SecurityRunRow[]>("/api/security/runs") });

export function useSecurityResults(runId: string) {
  return useQuery({
    queryKey: ["security", "run", runId],
    queryFn: () => api.get<SecurityResults>(`/api/security/runs/${runId}`),
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.run.status) ? 2500 : false),
  });
}

export const useSecurityPreflight = () =>
  useMutation({ mutationFn: (cfg: SecurityConfig) => api.post<Preflight>("/api/security/preflight", cfg) });
export const useStartSecurity = () =>
  useMutation({ mutationFn: (cfg: SecurityConfig) => api.post<RunSummary>("/api/security/runs", cfg) });

export function useImportGarak() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, name }: { file: File; name: string }) => {
      const form = new FormData();
      form.append("file", file);
      form.append("name", name);
      return api.upload<RunSummary>("/api/security/import/garak", form);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security"] }),
  });
}

export const promptfooExportUrl = (cfg: SecurityConfig) =>
  `/api/security/suites/${cfg.suite}/promptfoo.yaml${qs({ target_model: cfg.target_model, judge_model: cfg.judge_model ?? "", categories: cfg.categories.join(",") })}`;
