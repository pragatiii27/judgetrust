import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Pagination } from "@/components/data/Pagination";
import { VerdictBadge } from "@/components/data/StatusBadge";
import { Input } from "@/components/ui/input";
import { useRunCases } from "@/lib/evalQueries";
import { formatMs } from "@/lib/format";
import type { RunDetail } from "@/lib/types";
import { cn } from "@/lib/utils";

export const CASE_FILTERS = [
  ["", "All"],
  ["pass", "Passed"],
  ["fail", "Failed"],
  ["indeterminate", "Indeterminate"],
  ["error", "Errors"],
  ["skipped", "Skipped"],
  ["pending", "Pending"],
] as const;

export function CasesTab({
  run,
  verdict,
  criterion,
  setFilter,
  onOpen,
}: {
  run: RunDetail;
  verdict: string;
  criterion: string;
  setFilter: (verdict: string, criterion?: string) => void;
  onOpen: (id: string) => void;
}) {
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
  useEffect(() => setPage(1), [verdict, criterion]);
  const { data, isLoading } = useRunCases(run.id, { verdict, q, page, criterion });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Filter cases" className="flex flex-wrap gap-1">
          {CASE_FILTERS.map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={verdict === v && !criterion}
              onClick={() => setFilter(v)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs",
                verdict === v && !criterion ? "border-accent bg-accent/12 text-accent-text" : "border-border text-fg-muted hover:bg-surface-2",
              )}
            >
              {label}
              {v && v !== "pending" && run.counts[v as keyof typeof run.counts] > 0 && <span className="ml-1 font-mono">{run.counts[v as keyof typeof run.counts]}</span>}
            </button>
          ))}
          {criterion && (
            <button type="button" onClick={() => setFilter("")} className="rounded-full border border-accent bg-accent/12 px-3 py-1 text-xs text-accent-text">
              {criterion.replace(":", " = ")} ✕
            </button>
          )}
        </div>
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
          <Input aria-label="Search prompts and responses" placeholder="Search prompts and responses" className="h-9 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading && <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />}
      {data && data.items.length === 0 && <p className="py-10 text-center text-sm text-fg-muted">No cases match.</p>}
      {data && data.items.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-4 py-2 font-medium">Prompt</th>
                {run.criteria.map((c) => (
                  <th key={c} className="px-3 py-2 font-medium capitalize">
                    {c.replace("_", " ")}
                  </th>
                ))}
                <th className="px-3 py-2 font-medium">Case</th>
                <th className="px-4 py-2 text-right font-medium">Target time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-surface-2/50" onClick={() => onOpen(c.id)}>
                  <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">{c.idx + 1}</td>
                  <td className="max-w-md px-4 py-2.5">
                    <button type="button" className="block w-full truncate text-left hover:text-accent-text" onClick={(e) => (e.stopPropagation(), onOpen(c.id))}>
                      {c.prompt}
                    </button>
                    {c.error && <span className="block truncate text-xs text-error">{c.error}</span>}
                  </td>
                  {run.criteria.map((cr) => (
                    <td key={cr} className="px-3 py-2.5">
                      {c.criteria[cr] ? <VerdictBadge verdict={c.criteria[cr]} /> : <span className="text-xs text-fg-muted">—</span>}
                    </td>
                  ))}
                  <td className="px-3 py-2.5">
                    <VerdictBadge verdict={c.verdict} />
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs">{formatMs(c.target_latency_ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={page} pageSize={50} total={data.total} onPage={setPage} />}
    </div>
  );
}
