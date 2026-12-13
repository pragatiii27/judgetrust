import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

interface SeedState {
  status: "idle" | "running" | "done" | "failed";
  lines: string[];
  started_at: string | null;
  finished_at: string | null;
}

const KEY = ["demo", "seed"] as const;

/**
 * "Add example data": runs real evaluations, a security test, a comparison, an adaptive study and a
 * bias test on the user's own Ollama models, plus two real garak reports. Same as scripts\seed.ps1.
 * Shown on the Overview when the workspace has no runs yet, and while seeding is in progress.
 */
export function ExampleDataPanel({ hasRuns }: { hasRuns: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get<SeedState>("/api/demo/seed"),
    refetchInterval: (q) => (q.state.data?.status === "running" ? 3000 : false),
  });
  const start = useMutation({
    mutationFn: () => api.post<SeedState>("/api/demo/seed"),
    onSuccess: (s) => qc.setQueryData(KEY, s),
  });
  const status = data?.status ?? "idle";
  const lines = data?.lines ?? [];

  // New runs show up while seeding; refresh the counts and lists as lines arrive.
  const seen = useRef(0);
  useEffect(() => {
    if (lines.length === seen.current) return;
    seen.current = lines.length;
    qc.invalidateQueries({ queryKey: ["overview"] });
    qc.invalidateQueries({ queryKey: ["runs"] });
    qc.invalidateQueries({ queryKey: ["experiments"] });
  }, [lines.length, qc]);

  if (status === "idle" && hasRuns) return null;

  return (
    <Card className="mb-6" aria-live="polite">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {status === "running" ? (
            <Loader2 className="size-4 animate-spin text-accent-text" aria-hidden="true" />
          ) : status === "done" ? (
            <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
          ) : status === "failed" ? (
            <CircleAlert className="size-4 text-error" aria-hidden="true" />
          ) : (
            <Sparkles className="size-4 text-accent-text" aria-hidden="true" />
          )}
          {status === "running"
            ? "Adding example data…"
            : status === "done"
              ? "Example data added"
              : status === "failed"
                ? "Example data stopped"
                : "Want something to look at first?"}
        </CardTitle>
        <CardDescription>
          Runs a small evaluation, a security test, a model comparison, an adaptive study and a bias test on
          your own Ollama models, and imports two real garak reports. Every result is a real model call, so on
          a laptop CPU it takes a while. Human labels are left for you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {status === "idle" && (
          <Button onClick={() => start.mutate()} disabled={start.isPending}>
            {start.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />} Add example data
          </Button>
        )}
        {start.isError && <p className="mt-3 text-sm text-error">{(start.error as Error).message}</p>}
        {lines.length > 0 && (
          <ol className="max-h-56 overflow-y-auto rounded-lg border border-border bg-bg/60 p-3 font-mono text-xs leading-relaxed text-fg-muted">
            {lines.map((l, i) => (
              <li key={i} className={l.startsWith("ERROR") ? "text-error" : undefined}>
                {l}
              </li>
            ))}
          </ol>
        )}
        {status === "failed" && (
          <Button className="mt-3" variant="outline" onClick={() => start.mutate()} disabled={start.isPending}>
            Try again
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
