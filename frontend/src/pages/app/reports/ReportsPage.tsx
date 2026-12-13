import { printReport } from "@/lib/printReport";
import { href } from "@/lib/api";
import { Download, ExternalLink, FileText, Printer, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/data/PageHeader";
import { Pagination } from "@/components/data/Pagination";
import { RunStatusBadge } from "@/components/data/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tilt } from "@/components/visual/Tilt";
import { useAllRuns } from "@/lib/evalQueries";
import { formatDateTime } from "@/lib/format";
import type { RunSummary } from "@/lib/types";

const KIND_LABEL: Record<string, string> = {
  evaluation: "Evaluation",
  security: "Security test",
  comparison: "Model comparison",
  adaptive: "Adaptive study",
  bias: "Bias test",
};

/** Where a run's report lives. Adaptive studies and bias tests have their results page instead. */
function reportOf(r: RunSummary): { base: string; page: string } | { base: null; page: string } {
  switch (r.kind) {
    case "security":
      return { base: `/api/security/runs/${r.id}/report`, page: `/app/security/runs/${r.id}` };
    case "comparison":
      return { base: `/api/comparisons/${r.experiment_id}/report`, page: `/app/comparison/${r.experiment_id}` };
    case "adaptive":
      return { base: null, page: `/app/adaptive/${r.experiment_id}` };
    case "bias":
      return { base: null, page: `/app/reliability?tab=bias&bias=${r.id}` };
    default:
      return { base: `/api/runs/${r.id}/report`, page: `/app/runs/${r.id}` };
  }
}

const FINISHED = new Set(["completed", "failed", "cancelled", "interrupted"]);

function ReportCard({ r }: { r: RunSummary }) {
  const rep = reportOf(r);
  const kind = r.kind ?? "evaluation";
  return (
    <Tilt as="li" className="rounded-xl" max={4}>
      <article className="flex h-full flex-col rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">{KIND_LABEL[kind] ?? kind}</Badge>
          <RunStatusBadge status={r.status} />
          <span className="ml-auto text-xs text-fg-muted">{formatDateTime(r.finished_at ?? r.created_at)}</span>
        </div>
        <h2 className="mt-3 text-lg tracking-tight">
          <Link to={rep.page} className="hover:text-accent-text">
            {r.experiment_name}
            {kind !== "comparison" && <span className="text-fg-muted"> #{r.run_number}</span>}
          </Link>
        </h2>
        <p className="mt-1.5 line-clamp-3 text-sm text-fg-muted">
          {r.description || `${r.target_model}${r.judge_model ? ` judged by ${r.judge_model}` : ""}.`}
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          {rep.base ? (
            <>
              <a
                href={href(`${rep.base}.html?inline=true`)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-fg"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" /> Open report{" "}
                <span className="sr-only">for {r.experiment_name} (new tab)</span>
              </a>
              <a
                href={href(`${rep.base}.html`)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3.5 text-xs hover:bg-surface-2"
              >
                <Download className="size-3.5" aria-hidden="true" /> HTML{" "}
                <span className="sr-only">report for {r.experiment_name}</span>
              </a>
              <button
                type="button"
                onClick={() => printReport(`${rep.base}.html`)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3.5 text-xs hover:bg-surface-2"
              >
                <Printer className="size-3.5" aria-hidden="true" /> PDF{" "}
                <span className="sr-only">of the report for {r.experiment_name} (opens the print dialog)</span>
              </button>
              <a
                href={href(`${rep.base}.md`)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3.5 text-xs hover:bg-surface-2"
              >
                <Download className="size-3.5" aria-hidden="true" /> Markdown{" "}
                <span className="sr-only">report for {r.experiment_name}</span>
              </a>
            </>
          ) : (
            <Link
              to={rep.page}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3.5 text-xs hover:bg-surface-2"
            >
              Open results <span className="sr-only">for {r.experiment_name}</span>
            </Link>
          )}
        </div>
      </article>
    </Tilt>
  );
}

/** Every finished run's report in one place. Reports are built from the saved results when opened. */
export function ReportsPage() {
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

  // A comparison is one report for all its models, so show it once.
  const seen = new Set<string>();
  const items = (data?.items ?? []).filter((r) => {
    if (!FINISHED.has(r.status)) return false;
    if (r.kind !== "comparison") return true;
    if (seen.has(r.experiment_id)) return false;
    seen.add(r.experiment_id);
    return true;
  });

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title="Reports"
        description="A readable report for every finished run: what was tested, the results with sample sizes and intervals, how far the judge was checked, and the limits of the data. Open it in a tab, or download HTML or Markdown."
      />
      <div className="relative mb-6 w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
        <Input aria-label="Search reports by name" placeholder="Search by name" className="h-9 pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {isLoading && <div className="h-40 animate-pulse rounded-xl bg-surface" aria-busy="true" />}
      {data && items.length === 0 && (
        <EmptyState icon={FileText} title={q ? "No reports match" : "No reports yet"}>
          {q ? "Try a different name." : "A report appears here when a run finishes. Try Add example data on the Overview."}
        </EmptyState>
      )}
      {items.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((r) => (
            <ReportCard key={r.id} r={r} />
          ))}
        </ul>
      )}
      {data && <Pagination page={page} pageSize={25} total={data.total} onPage={setPage} />}
    </div>
  );
}
