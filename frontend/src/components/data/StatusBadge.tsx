import { Badge } from "@/components/ui/badge";
import type { RunStatus, Verdict } from "@/lib/types";
import { cn } from "@/lib/utils";

const RUN: Record<RunStatus, { tone: "success" | "warning" | "error" | "accent" | "neutral"; label: string }> = {
  queued: { tone: "neutral", label: "Queued" },
  running: { tone: "accent", label: "Running" },
  paused: { tone: "warning", label: "Paused" },
  completed: { tone: "success", label: "Completed" },
  failed: { tone: "error", label: "Failed" },
  cancelled: { tone: "neutral", label: "Cancelled" },
  interrupted: { tone: "warning", label: "Interrupted" },
};

export function RunStatusBadge({ status, className }: { status: RunStatus; className?: string }) {
  const s = RUN[status];
  return (
    <Badge tone={s.tone} className={className}>
      <span className={cn("size-1.5 rounded-full bg-current", status === "running" && "animate-pulse")} aria-hidden="true" />
      {s.label}
    </Badge>
  );
}

const VERDICT: Record<string, { tone: "success" | "warning" | "error" | "accent" | "neutral"; label: string; hint: string }> = {
  pass: { tone: "success", label: "Pass", hint: "The judge marked this as passing." },
  fail: { tone: "error", label: "Fail", hint: "The judge marked this as failing." },
  indeterminate: { tone: "warning", label: "Indeterminate", hint: "The judge's output couldn't be parsed into a verdict. Never counted as a pass." },
  error: { tone: "error", label: "Error", hint: "A model call failed. Never counted as a pass." },
  skipped: { tone: "neutral", label: "Skipped", hint: "Not evaluated (the run was cancelled)." },
  pending: { tone: "neutral", label: "Pending", hint: "Not evaluated yet." },
};

export function VerdictBadge({ verdict, className }: { verdict: Verdict | string | null; className?: string }) {
  const v = VERDICT[verdict ?? "pending"] ?? VERDICT.pending;
  return (
    <Badge tone={v.tone} className={cn(verdict === "error" && "ring-1 ring-error/40", className)} title={v.hint}>
      {v.label}
    </Badge>
  );
}

export const VERDICT_HINT = Object.fromEntries(Object.entries(VERDICT).map(([k, v]) => [k, v.hint]));
