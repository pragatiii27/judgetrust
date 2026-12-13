import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "./api";
import type {
  CaseDetail,
  CaseRow,
  ColumnMapping,
  Criterion,
  Dataset,
  DatasetItem,
  DatasetPreview,
  EvaluationConfig,
  ExperimentRow,
  LogEntry,
  OverviewStats,
  Page,
  Preflight,
  RunDetail,
  RunMetrics,
  RunSummary,
} from "./types";

export const ek = {
  datasets: ["datasets"] as const,
  datasetItems: (versionId: string, offset: number) => ["datasets", "items", versionId, offset] as const,
  criteria: ["criteria"] as const,
  experiments: (p: object) => ["experiments", p] as const,
  run: (id: string) => ["run", id] as const,
  runCases: (id: string, p: object) => ["run", id, "cases", p] as const,
  case: (runId: string, caseId: string, verdict: string) => ["run", runId, "case", caseId, verdict] as const,
  metrics: (id: string) => ["run", id, "metrics"] as const,
  logs: (id: string) => ["run", id, "logs"] as const,
  active: ["runs", "active"] as const,
  runs: (p: object) => ["runs", "all", p] as const,
  overview: ["overview"] as const,
};

// ---------- datasets ----------

export const useDatasets = () => useQuery({ queryKey: ek.datasets, queryFn: () => api.get<Dataset[]>("/api/datasets") });

export function useDatasetItems(versionId: string | undefined, offset = 0, limit = 10) {
  return useQuery({
    queryKey: ek.datasetItems(versionId ?? "", offset),
    queryFn: () => api.get<{ items: DatasetItem[]; total: number }>(`/api/datasets/versions/${versionId}/items${qs({ offset, limit })}`),
    enabled: !!versionId,
    placeholderData: keepPreviousData,
  });
}

export function usePreviewDataset() {
  return useMutation({
    mutationFn: (file: File) => {
      const f = new FormData();
      f.append("file", file);
      return api.upload<DatasetPreview>("/api/datasets/preview", f);
    },
  });
}

export function useCreateDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { file: File; name: string; description: string; mapping: ColumnMapping }) => {
      const f = new FormData();
      f.append("file", v.file);
      f.append("name", v.name);
      f.append("description", v.description);
      f.append("mapping", JSON.stringify(v.mapping));
      return api.upload<Dataset>("/api/datasets", f);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ek.datasets }),
  });
}

export function useInstallSamples() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<Dataset[]>("/api/datasets/samples"),
    onSuccess: (d) => {
      qc.setQueryData(ek.datasets, d);
      qc.invalidateQueries({ queryKey: ek.overview });
    },
  });
}

export function useDeleteDataset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/datasets/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ek.datasets });
      qc.invalidateQueries({ queryKey: ek.overview });
    },
  });
}

// ---------- evaluations ----------

export const useCriteria = () =>
  useQuery({ queryKey: ek.criteria, queryFn: () => api.get<Criterion[]>("/api/evaluations/criteria"), staleTime: Infinity });

export function usePreflight() {
  return useMutation({ mutationFn: (cfg: EvaluationConfig) => api.post<Preflight>("/api/evaluations/preflight", cfg) });
}

export function useCreateEvaluation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (cfg: EvaluationConfig) => api.post<RunSummary>("/api/evaluations", cfg),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["experiments"] });
      qc.invalidateQueries({ queryKey: ek.active });
      qc.invalidateQueries({ queryKey: ek.overview });
    },
  });
}

export interface ExperimentQuery {
  q: string;
  status: string;
  sort: string;
  page: number;
  page_size: number;
}

export function useExperiments(p: ExperimentQuery) {
  return useQuery({
    queryKey: ek.experiments(p),
    queryFn: () => api.get<Page<ExperimentRow>>(`/api/evaluations${qs({ ...p })}`),
    placeholderData: keepPreviousData,
  });
}

export function useDeleteExperiment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/api/evaluations/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["experiments"] });
      qc.invalidateQueries({ queryKey: ["runs"] });
      qc.invalidateQueries({ queryKey: ["comparisons"] });
      qc.invalidateQueries({ queryKey: ek.overview });
    },
  });
}

export const useRunConfig = (runId: string | null) =>
  useQuery({
    queryKey: ["run", runId, "config"],
    queryFn: () => api.get<EvaluationConfig>(`/api/runs/${runId}/config`),
    enabled: !!runId,
  });

// ---------- runs ----------

export const useRun = (id: string) => useQuery({ queryKey: ek.run(id), queryFn: () => api.get<RunDetail>(`/api/runs/${id}`) });

export function useRunCases(id: string, p: { verdict: string; q: string; page: number; criterion?: string }) {
  return useQuery({
    queryKey: ek.runCases(id, p),
    queryFn: () => api.get<Page<CaseRow>>(`/api/runs/${id}/cases${qs({ ...p, page_size: 50 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useCase(runId: string, caseId: string | null, verdict = "") {
  return useQuery({
    queryKey: ek.case(runId, caseId ?? "", verdict),
    queryFn: () => api.get<CaseDetail>(`/api/runs/${runId}/cases/${caseId}${qs({ verdict })}`),
    enabled: !!caseId,
  });
}

export const useRunMetrics = (id: string) =>
  useQuery({ queryKey: ek.metrics(id), queryFn: () => api.get<RunMetrics>(`/api/runs/${id}/metrics`) });

export const useRunLogs = (id: string) =>
  useQuery({ queryKey: ek.logs(id), queryFn: () => api.get<LogEntry[]>(`/api/runs/${id}/logs`) });

export const useActiveRuns = (enabled = true) =>
  useQuery({ queryKey: ek.active, queryFn: () => api.get<RunSummary[]>("/api/runs/active"), enabled });

export function useAllRuns(p: { page: number; q: string }) {
  return useQuery({
    queryKey: ek.runs(p),
    queryFn: () => api.get<Page<RunSummary>>(`/api/runs${qs({ ...p, page_size: 25 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useRunControl() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; action: "pause" | "resume" | "cancel" | "retry_errors" }) =>
      api.post<RunSummary>(`/api/runs/${v.id}/control`, { action: v.action }),
    onSuccess: (_s, v) => {
      qc.invalidateQueries({ queryKey: ek.run(v.id) });
      qc.invalidateQueries({ queryKey: ek.active });
    },
  });
}

export function useRerun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<RunSummary>(`/api/runs/${id}/rerun`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["experiments"] });
      qc.invalidateQueries({ queryKey: ek.active });
      qc.invalidateQueries({ queryKey: ["runs"] });
    },
  });
}

export const useOverviewStats = () =>
  useQuery({ queryKey: ek.overview, queryFn: () => api.get<OverviewStats>("/api/overview") });
