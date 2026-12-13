import { useRunLogs } from "@/lib/evalQueries";
import { cn } from "@/lib/utils";

export function LogsTab({ runId }: { runId: string }) {
  const { data, isLoading } = useRunLogs(runId);
  if (isLoading) return <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  if (!data?.length) return <p className="py-10 text-center text-sm text-fg-muted">No log entries.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <ol className="max-h-[60vh] divide-y divide-border overflow-y-auto font-mono text-xs" aria-label="Run log">
        {data.map((l, i) => (
          <li key={l.id ?? i} className="flex gap-3 px-4 py-1.5">
            <time className="shrink-0 text-fg-muted" dateTime={l.ts}>
              {new Date(l.ts).toLocaleTimeString()}
            </time>
            <span className={cn("w-14 shrink-0 uppercase", l.level === "error" ? "text-error" : l.level === "warning" ? "text-warning" : "text-fg-muted")}>{l.level}</span>
            <span className="whitespace-pre-wrap break-words">{l.message}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
