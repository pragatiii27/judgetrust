import { Copy, Download, FlaskConical, MoreHorizontal, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/data/PageHeader";
import { Pagination } from "@/components/data/Pagination";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError, href } from "@/lib/api";
import { useDeleteExperiment, useExperiments, useRerun } from "@/lib/evalQueries";
import { timeAgo } from "@/lib/format";
import type { ExperimentRow } from "@/lib/types";
import { toast } from "@/stores/toast";

export function EvaluationsPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "created_desc";
  const page = Number(params.get("page") ?? 1);
  const [search, setSearch] = useState(q);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };

  // Debounced search: update the URL 300 ms after typing stops.
  const setRef = useRef(set);
  setRef.current = set;
  useEffect(() => {
    if (search === q) return;
    const t = setTimeout(() => setRef.current("q", search), 300);
    return () => clearTimeout(t);
  }, [search, q]);

  const { data, isLoading, error } = useExperiments({ q, status, sort, page, page_size: 20 });
  const [toDelete, setToDelete] = useState<ExperimentRow | null>(null);
  const del = useDeleteExperiment();
  const filtered = !!(q || status);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title="Evaluations"
        description="Every evaluation experiment and its latest run."
        actions={
          <Button asChild>
            <Link to="/app/evaluations/new">
              <Plus /> New evaluation
            </Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
          <Input
            aria-label="Search experiments"
            placeholder="Search name, model or dataset"
            className="h-9 pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select aria-label="Filter by status" value={status} onChange={(e) => set("status", e.target.value)}>
          <option value="">All statuses</option>
          <option value="queued,running">Active</option>
          <option value="completed">Completed</option>
          <option value="paused,interrupted">Paused or interrupted</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        <Select aria-label="Sort" value={sort} onChange={(e) => set("sort", e.target.value)}>
          <option value="created_desc">Newest first</option>
          <option value="created_asc">Oldest first</option>
          <option value="name_asc">Name A–Z</option>
          <option value="name_desc">Name Z–A</option>
        </Select>
      </div>

      {error && <p className="text-sm text-error">{error.message}</p>}
      {isLoading && <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />}

      {data && data.total === 0 && !filtered && (
        <EmptyState
          icon={FlaskConical}
          title="No evaluations yet"
          action={
            <Button asChild>
              <Link to="/app/evaluations/new">
                <Plus /> Create your first evaluation
              </Link>
            </Button>
          }
        >
          Pick a target model, a judge model and a dataset. Built-in sample datasets are available if you don't have one yet.
        </EmptyState>
      )}
      {data && data.total === 0 && filtered && <p className="py-10 text-center text-sm text-fg-muted">No experiments match these filters.</p>}

      {data && data.total > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-surface-2/50 text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Experiment</th>
                <th className="px-4 py-2.5 font-medium">Target</th>
                <th className="px-4 py-2.5 font-medium">Judge</th>
                <th className="px-4 py-2.5 font-medium">Dataset</th>
                <th className="px-4 py-2.5 font-medium">Criteria</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Cases</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
                <th className="px-2 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((e) => (
                <Row key={e.id} e={e} onDelete={() => setToDelete(e)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={page} pageSize={20} total={data.total} onPage={(p) => set("page", String(p))} />}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.name}"?`}
        confirmLabel="Delete experiment"
        destructive
        pending={del.isPending}
        onConfirm={() => del.mutate(toDelete!.id, { onSuccess: () => setToDelete(null) })}
      >
        <p>
          This permanently deletes all {toDelete?.run_count} run(s), their responses, verdicts and logs. Export first if you want to keep a copy.
        </p>
        {del.error && <p className="text-error">{del.error.message}</p>}
      </ConfirmDialog>
    </div>
  );
}

/** Turns a failed-preflight API error into one readable sentence. */
export function preflightMessage(err: unknown): string {
  if (err instanceof ApiError && Array.isArray(err.details) && err.details.length) {
    return (err.details as { message?: string }[]).map((d) => d.message).filter(Boolean).join(" ");
  }
  return (err as Error).message;
}

function Row({ e, onDelete }: { e: ExperimentRow; onDelete: () => void }) {
  const r = e.latest_run;
  const navigate = useNavigate();
  const rerun = useRerun();
  const active = r.status === "queued" || r.status === "running";
  return (
    <tr className="hover:bg-surface-2/40">
      <td className="px-4 py-3">
        <Link to={`/app/runs/${r.id}`} className="font-medium hover:text-accent-text">
          {e.name}
        </Link>
        <div className="text-xs text-fg-muted">
          Run #{r.run_number}
          {e.run_count > 1 && ` of ${e.run_count}`}
          {e.tags.length > 0 && ` · ${e.tags.join(", ")}`}
        </div>
      </td>
      <td className="px-4 py-3 font-mono text-xs">{r.target_model}</td>
      <td className="px-4 py-3 font-mono text-xs">{r.judge_model}</td>
      <td className="max-w-40 truncate px-4 py-3 text-xs" title={r.dataset_name}>
        {r.dataset_name}
      </td>
      <td className="px-4 py-3 text-xs text-fg-muted">{r.criteria.map((c) => c.replace("_", " ")).join(", ")}</td>
      <td className="px-4 py-3">
        <RunStatusBadge status={r.status} />
      </td>
      <td className="px-4 py-3 text-right font-mono text-xs">
        {r.done_cases}/{r.total_cases}
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-xs text-fg-muted">{timeAgo(e.created_at)}</td>
      <td className="px-2 py-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Actions for ${e.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => navigate(`/app/runs/${r.id}`)}>Open</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/app/evaluations/new?from=${r.id}`)}>
              <Copy /> Duplicate settings
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={active || rerun.isPending}
              onSelect={() =>
                rerun.mutate(r.id, {
                  onSuccess: (n) => navigate(`/app/runs/${n.id}`),
                  onError: (err) => toast.error(`Rerun failed: ${preflightMessage(err)}`),
                })
              }
            >
              <RotateCcw /> Rerun
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={href(`/api/runs/${r.id}/export.csv`)} download>
                <Download /> Export CSV
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href={href(`/api/runs/${r.id}/export.json`)} download>
                <Download /> Export JSON
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={active} onSelect={onDelete} className="text-error">
              <Trash2 /> Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  );
}
