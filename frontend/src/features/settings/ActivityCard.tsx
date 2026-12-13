import { useInfiniteQuery } from "@tanstack/react-query";
import { Download, History } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, href, qs } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { type AuditEvent, useTeam } from "@/lib/team";
import { useWorkspaceStore } from "@/stores/workspace";

const FILTERS: [string, string][] = [
  ["", "Everything"],
  ["evaluation,comparison,security,adaptive,bias,run,experiment", "Runs"],
  ["dataset", "Datasets"],
  ["label", "Labels"],
  ["member", "Team"],
  ["token", "API tokens"],
  ["auth", "Logins"],
];

interface Page {
  items: AuditEvent[];
  has_more: boolean;
}

/** The audit log: who did what in this workspace. Append-only; nothing in the app can edit it. */
export function ActivityCard() {
  const { data: team } = useTeam();
  const ws = useWorkspaceStore((s) => s.active?.id ?? null);
  const [filter, setFilter] = useState("");
  const q = useInfiniteQuery({
    queryKey: ["audit", ws, filter],
    enabled: team?.role === "owner",
    initialPageParam: "",
    queryFn: ({ pageParam }) => api.get<Page>(`/api/audit${qs({ action: filter, before: pageParam, limit: 50 })}`),
    getNextPageParam: (last) => (last.has_more && last.items.length ? last.items[last.items.length - 1].at : undefined),
  });
  if (team?.role !== "owner") return null;
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="size-4 text-accent-text" aria-hidden="true" /> Activity log
        </CardTitle>
        <CardDescription>
          Who did what in this workspace, and when: runs started and deleted, datasets, labels, baselines, tokens and
          team changes. Nothing can edit or remove these entries.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1.5">
            {FILTERS.map(([v, label]) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={filter === v}
                onClick={() => setFilter(v)}
                className={
                  filter === v
                    ? "rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-fg"
                    : "rounded-full border border-border px-3 py-1 text-xs text-fg-muted hover:bg-surface-2"
                }
              >
                {label}
              </button>
            ))}
          </div>
          <a
            href={href("/api/audit.csv")}
            download
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs hover:bg-surface-2"
          >
            <Download className="size-3.5" aria-hidden="true" /> CSV
          </a>
        </div>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Activity, newest first</caption>
              <thead className="text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">When</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Who</th>
                  <th scope="col" className="py-2 pr-4 font-medium">What</th>
                  <th scope="col" className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap py-2 pr-4 text-fg-muted">{formatDateTime(e.at)}</td>
                    <td className="py-2 pr-4 font-mono text-xs">{e.user_email || "—"}</td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {e.action_label}
                      {e.via === "token" && <span className="ml-1.5 text-xs text-fg-muted">(API token)</span>}
                    </td>
                    <td className="py-2 text-fg-muted">{e.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-fg-muted">{q.isLoading ? "Loading…" : "Nothing here yet."}</p>
        )}
        {q.hasNextPage && (
          <Button size="sm" variant="outline" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
            Show older
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
