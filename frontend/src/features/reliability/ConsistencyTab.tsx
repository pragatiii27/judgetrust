import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CiBar } from "@/features/evaluations/run/MetricsTab";
import { formatPct } from "@/lib/format";
import { type ReliabilityScope, useConsistency, useCreateRechecks } from "@/lib/reliability";

export function ConsistencyTab({ scope, startRechecks }: { scope: ReliabilityScope; startRechecks: () => void }) {
  const { data: c, isLoading } = useConsistency(scope);
  const create = useCreateRechecks();
  const [n, setN] = useState(10);
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader>
          <CardTitle>How consistent are your own labels?</CardTitle>
          <CardDescription>
            Your first label vs a later blind re-label of the same item. With one person this is the only agreement check possible; it is not
            inter-annotator agreement.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {isLoading || !c ? (
            <div className="h-24 animate-pulse rounded bg-surface-2" aria-busy="true" />
          ) : c.n === 0 ? (
            <p className="text-fg-muted">No re-labels yet.{c.pending > 0 && ` ${c.pending} re-checks are waiting in the Label tab.`}</p>
          ) : (
            <>
              {!c.enough && <p className="text-warning">Only {c.n} re-labels. At least 10 are needed before this means much.</p>}
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-fg-muted">Self-agreement</p>
                  <p className="tabular text-2xl font-light tracking-tight">{formatPct(c.agreement.value, 1)}</p>
                  {c.agreement.ci && c.agreement.value != null && (
                    <>
                      <CiBar lo={c.agreement.ci[0]} hi={c.agreement.ci[1]} p={c.agreement.value} className="mt-1.5" />
                      <p className="mt-1 text-xs text-fg-muted">
                        95% CI {formatPct(c.agreement.ci[0], 1)}–{formatPct(c.agreement.ci[1], 1)} · {c.agreement.k}/{c.n}
                      </p>
                    </>
                  )}
                </div>
                <div>
                  <p className="text-xs text-fg-muted">Kappa (first vs re-label)</p>
                  <p className="tabular text-2xl font-light tracking-tight">{c.kappa.value == null ? "—" : c.kappa.value.toFixed(2)}</p>
                  <p className="text-xs text-fg-muted">{c.kappa.ci ? `95% CI ${c.kappa.ci[0].toFixed(2)}–${c.kappa.ci[1].toFixed(2)}` : "Undefined (every label the same)"}</p>
                </div>
              </div>
              {c.uncertain > 0 && <p className="text-xs text-fg-muted">{c.uncertain} pairs left out because one of the labels was "unsure".</p>}
              {c.changed.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-medium text-fg-muted">You changed your mind on</p>
                  <ul className="space-y-1">
                    {c.changed.map((x) => (
                      <li key={`${x.test_case_id}:${x.criterion.id}`} className="flex gap-2 text-xs">
                        <span className="font-mono">
                          {x.first} → {x.again}
                        </span>
                        <span className="truncate text-fg-muted">{x.prompt}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-fg-muted">Items you can't label consistently are often ambiguous. Consider tightening the criterion, or labeling them "unsure".</p>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Queue blind re-checks</CardTitle>
          <CardDescription>Picks random items you've already labeled. Works best a day or more later, so you don't remember your answers.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(
                { ...scope, n },
                {
                  onSuccess: (r) => {
                    setMsg(r.created ? `Queued ${r.created} re-checks.` : "Nothing left to re-check in this scope.");
                    if (r.created) startRechecks();
                  },
                },
              );
            }}
          >
            <div className="grow">
              <label htmlFor="recheck-n" className="text-xs text-fg-muted">
                How many
              </label>
              <Input id="recheck-n" type="number" min={1} max={200} value={n} onChange={(e) => setN(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
            </div>
            <Button type="submit" disabled={create.isPending}>
              <RotateCcw className="size-4" aria-hidden="true" /> Queue
            </Button>
          </form>
          {msg && (
            <p className="text-sm text-fg-muted" role="status">
              {msg}
            </p>
          )}
          {c && c.pending > 0 && (
            <Button variant="outline" className="w-full" onClick={startRechecks}>
              Label {c.pending} waiting re-checks
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
