import { GitCompare, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useComparisons } from "@/lib/comparison";
import { timeAgo } from "@/lib/format";

export function ComparisonListPage() {
  const { data, isLoading } = useComparisons();
  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-8">
      <PageHeader
        title="Model Comparison"
        description="Run the same evaluation on several models and compare them on the same cases, with fairness checks."
        actions={
          <Button asChild>
            <Link to="/app/comparison/new">
              <Plus className="size-4" aria-hidden="true" /> New comparison
            </Link>
          </Button>
        }
      />
      {isLoading ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      ) : !data?.length ? (
        <EmptyState icon={GitCompare} title="No comparisons yet" action={<Button asChild><Link to="/app/comparison/new">New comparison</Link></Button>}>
          Pick two to four installed models and one judge. Each model answers the same cases, one model at a time.
        </EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Models</th>
                <th className="px-4 py-2 font-medium">Judge</th>
                <th className="px-4 py-2 font-medium">Dataset</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id} className="border-t border-border">
                  <td className="px-4 py-2">
                    <Link to={`/app/comparison/${c.id}`} className="font-medium text-accent-text hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{c.models.join(" · ")}</td>
                  <td className="px-4 py-2 font-mono text-xs">{c.judge_model}</td>
                  <td className="px-4 py-2">{c.dataset_name}</td>
                  <td className="px-4 py-2 capitalize">{c.status}</td>
                  <td className="px-4 py-2 text-fg-muted">{timeAgo(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
