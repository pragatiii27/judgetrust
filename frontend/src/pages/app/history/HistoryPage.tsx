import { History, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/data/PageHeader";
import { Pagination } from "@/components/data/Pagination";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Input } from "@/components/ui/input";
import { useAllRuns } from "@/lib/evalQueries";
import { formatDateTime, formatDuration } from "@/lib/format";

export function HistoryPage() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const { data, isLoading } = useAllRuns({ page, q });

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader title="Experiment History" description="Every run, newest first. A rerun is a new record linked to the run it repeats; the original is never changed." />
      <div className="relative mb-4 w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <Input aria-label="Search by experiment name" placeholder="Search by experiment name" className="h-9 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {isLoading && <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />}
      {data && data.total === 0 && (
        <EmptyState icon={History} title={q ? "No runs match" : "No runs yet"}>
          {q ? "Try a different name." : "Runs appear here as soon as you start an evaluation."}
        </EmptyState>
      )}
      {data && data.total > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Experiment</th>
                <th className="px-4 py-2.5 font-medium">Run</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Target → Judge</th>
                <th className="px-4 py-2.5 font-medium">Dataset</th>
                <th className="px-4 py-2.5 text-right font-medium">Pass / Fail / Other</th>
                <th className="px-4 py-2.5 font-medium">Started</th>
                <th className="px-4 py-2.5 text-right font-medium">Run time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((r) => {
                const other = r.counts.indeterminate + r.counts.error + r.counts.skipped + r.counts.pending;
                return (
                  <tr key={r.id} className="hover:bg-surface-2/40">
                    <td className="px-4 py-2.5">
                      <Link to={`/app/runs/${r.id}`} className="font-medium hover:text-accent-text">
                        {r.experiment_name}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      #{r.run_number}
                      {r.parent_run_id && (
                        <Link to={`/app/runs/${r.parent_run_id}`} className="ml-1 text-fg-muted hover:text-accent-text">
                          (rerun)
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <RunStatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {r.target_model} → {r.judge_model}
                    </td>
                    <td className="max-w-44 truncate px-4 py-2.5 text-xs">{r.dataset_name}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs">
                      <span className="text-success">{r.counts.pass}</span> / <span className="text-error">{r.counts.fail}</span> / {other}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-fg-muted">{formatDateTime(r.started_at ?? r.created_at)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs">{formatDuration(r.elapsed_s)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={page} pageSize={25} total={data.total} onPage={setPage} />}
    </div>
  );
}
