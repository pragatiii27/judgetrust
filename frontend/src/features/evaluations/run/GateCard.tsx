import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, CircleMinus, Flag, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { ek } from "@/lib/evalQueries";
import { cn } from "@/lib/utils";
import type { RunDetail } from "@/lib/types";

interface GateCheck {
  id: string;
  label: string;
  status: "pass" | "fail" | "warn" | "skip";
  message: string;
}
interface GateResult {
  passed: boolean;
  checks: GateCheck[];
  baseline: { id: string; name: string; run_number: number } | null;
}

const ICON = { pass: CheckCircle2, fail: XCircle, warn: CircleAlert, skip: CircleMinus };
const TONE = { pass: "text-success", fail: "text-error", warn: "text-warning", skip: "text-fg-muted" };

/** The same quality gate the CI tool runs, on this run, with a pass-rate threshold you can try out. */
export function GateCard({ run }: { run: RunDetail }) {
  const qc = useQueryClient();
  const [threshold, setThreshold] = useState(80);
  const { data } = useQuery({
    queryKey: ["gate", run.id, threshold, run.status],
    queryFn: () => api.get<GateResult>(`/api/runs/${run.id}/gate?min_pass_rate=${threshold / 100}`),
    enabled: run.status === "completed",
  });
  const baseline = useMutation({
    mutationFn: (on: boolean) => api.put<{ is_baseline: boolean }>(`/api/runs/${run.id}/baseline`, { is_baseline: on }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["runs"] });
      qc.invalidateQueries({ queryKey: ek.run(run.id) });
      qc.invalidateQueries({ queryKey: ["gate"] });
    },
  });
  if (run.status !== "completed") return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-accent-text" aria-hidden="true" /> Quality gate
          {data && (
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                data.passed ? "bg-success/15 text-success" : "bg-error/15 text-error",
              )}
            >
              {data.passed ? "Passes" : "Fails"}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          The checks a CI pipeline runs with the judgetrust command-line tool. A drop against the baseline only fails the gate
          when it's bigger than 5% and unlikely to be chance.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1">
            <span className="text-xs text-fg-muted">Minimum pass rate (%)</span>
            <Input
              type="number"
              min={0}
              max={100}
              value={threshold}
              onChange={(e) => setThreshold(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
              className="h-9 w-28"
            />
          </label>
          <Button
            variant={run.is_baseline ? "default" : "outline"}
            size="sm"
            aria-pressed={run.is_baseline}
            disabled={baseline.isPending}
            onClick={() => baseline.mutate(!run.is_baseline)}
          >
            <Flag /> {run.is_baseline ? "Baseline" : "Set as baseline"}
          </Button>
          <p className="text-xs text-fg-muted">
            {run.is_baseline
              ? "Later runs on the same dataset, criteria and judge are compared to this one."
              : data?.baseline
                ? `Compared to baseline: ${data.baseline.name} #${data.baseline.run_number}.`
                : "No baseline for this dataset, criteria and judge yet."}
          </p>
        </div>
        {data && (
          <ul className="space-y-2">
            {data.checks.map((c) => {
              const Icon = ICON[c.status];
              return (
                <li key={c.id} className="flex gap-2.5">
                  <Icon className={cn("mt-0.5 size-4 shrink-0", TONE[c.status])} aria-hidden="true" />
                  <span>
                    <span className="font-medium">{c.label}</span>
                    <span className="sr-only"> ({c.status})</span>
                    <span className="block text-fg-muted">{c.message}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
