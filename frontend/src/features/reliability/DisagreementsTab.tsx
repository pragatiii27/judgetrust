import { ExternalLink, ThumbsUp } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { Card, CardContent } from "@/components/ui/card";
import { type ReliabilityScope, useDisagreements } from "@/lib/reliability";
import { cn } from "@/lib/utils";

const KINDS = [
  { id: "all", label: "All" },
  { id: "false_pass", label: "False passes (missed failures)" },
  { id: "false_fail", label: "False fails (false alarms)" },
];

export function DisagreementsTab({ scope, kind, setKind }: { scope: ReliabilityScope; kind: string; setKind: (k: string) => void }) {
  const { data, isLoading } = useDisagreements(scope, kind);
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Disagreement type" className="flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={kind === k.id}
            onClick={() => setKind(k.id)}
            className={cn("rounded-full border px-3 py-1 text-sm", kind === k.id ? "border-accent bg-accent/10" : "border-border text-fg-muted hover:text-fg")}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-fg-muted">Blind labels only. Opening a case shows the full evidence; it doesn't change your labels.</p>
      {isLoading || !data ? (
        <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
      ) : data.length === 0 ? (
        <EmptyState icon={ThumbsUp} title="No disagreements here">
          Either you and the judge agree on everything labeled so far, or nothing is labeled yet.
        </EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Disagreements">
          {data.map((d) => (
            <li key={`${d.test_case_id}:${d.criterion.id}`}>
              <Card>
                <CardContent className="space-y-2 p-4 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={cn("rounded px-1.5 py-px font-medium", d.kind === "false_pass" ? "bg-error/10 text-error" : "bg-warning/10 text-warning")}>
                      {d.kind === "false_pass" ? "False pass" : "False fail"}
                    </span>
                    <span className="text-fg-muted">
                      {d.criterion.name} · {d.run_label} · case {d.case_idx + 1} · {d.response_chars} chars
                    </span>
                    <Link to={`/app/runs/${d.run_id}?tab=cases&case=${d.test_case_id}`} className="ml-auto inline-flex items-center gap-1 text-accent-text hover:underline">
                      Open case <ExternalLink className="size-3" aria-hidden="true" />
                    </Link>
                  </div>
                  <p className="line-clamp-2">{d.prompt}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md border border-border p-2">
                      <p className="text-xs text-fg-muted">
                        You: <strong className="capitalize">{d.human}</strong>
                      </p>
                      <p className="text-xs">{d.human_notes || <em className="text-fg-muted">no notes</em>}</p>
                    </div>
                    <div className="rounded-md border border-border p-2">
                      <p className="text-xs text-fg-muted">
                        Judge: <strong className="capitalize">{d.judge}</strong>
                      </p>
                      <p className="text-xs">{d.judge_rationale || <em className="text-fg-muted">no rationale</em>}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
