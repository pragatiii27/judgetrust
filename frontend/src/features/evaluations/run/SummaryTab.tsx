import { GateCard } from "./GateCard";
import { Info } from "lucide-react";
import { Link } from "react-router-dom";
import { VERDICT_HINT } from "@/components/data/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRunMetrics } from "@/lib/evalQueries";
import { formatDateTime, formatDuration, formatPct, shortDigest } from "@/lib/format";
import type { RunDetail } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CiBar } from "./MetricsTab";

const ORDER = ["pass", "fail", "indeterminate", "error", "skipped", "pending"] as const;
const COLOR: Record<string, string> = {
  pass: "bg-success",
  fail: "bg-error",
  indeterminate: "bg-warning",
  error: "bg-error/50",
  skipped: "bg-fg-muted/40",
  pending: "bg-surface-2",
};

export function SummaryTab({ run, openCases }: { run: RunDetail; openCases: (verdict: string) => void }) {
  const { data: m } = useRunMetrics(run.id);
  const c = run.config;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              {ORDER.map((k) => (run.counts[k] ? <div key={k} className={COLOR[k]} style={{ width: `${(run.counts[k] / run.total_cases) * 100}%` }} /> : null))}
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {ORDER.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => openCases(k)}
                  title={VERDICT_HINT[k]}
                  className="rounded-md border border-border p-2 text-left hover:border-accent/50"
                >
                  <span className="flex items-center gap-1.5 text-xs capitalize text-fg-muted">
                    <span className={cn("size-2 rounded-full", COLOR[k])} /> {k}
                  </span>
                  <span className="mt-0.5 block tabular text-xl font-light tracking-tight">{run.counts[k]}</span>
                </button>
              ))}
            </div>
            {m && (
              <div className="rounded-md bg-surface-2/60 p-3 text-sm">
                <p>
                  Case pass rate: <strong className="font-mono">{formatPct(m.case_pass_rate, 1)}</strong>
                  {m.case_pass_rate_ci95 && (
                    <span className="text-fg-muted">
                      {" "}
                      (95% CI {formatPct(m.case_pass_rate_ci95[0], 1)}–{formatPct(m.case_pass_rate_ci95[1], 1)}, n = {m.n_determinate_cases})
                    </span>
                  )}
                </p>
                {m.case_pass_rate_ci95 && <CiBar lo={m.case_pass_rate_ci95[0]} hi={m.case_pass_rate_ci95[1]} p={m.case_pass_rate!} className="mt-2" />}
                <p className="mt-2 text-xs text-fg-muted">
                  A case passes only if every criterion passes. Indeterminate, errored, skipped and pending cases are left out of the denominator, never counted as passes.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Run</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-fg-muted">Created</dt>
              <dd>{formatDateTime(run.created_at)}</dd>
              <dt className="text-fg-muted">Finished</dt>
              <dd>{formatDateTime(run.finished_at)}</dd>
              <dt className="text-fg-muted">Run time</dt>
              <dd>{formatDuration(run.elapsed_s)}</dd>
              <dt className="text-fg-muted">Cases</dt>
              <dd>{run.total_cases}</dd>
              {run.error && (
                <>
                  <dt className="text-fg-muted">Error</dt>
                  <dd className="text-error">{run.error}</dd>
                </>
              )}
            </dl>
            {run.sibling_runs.length > 1 && (
              <div className="mt-4">
                <p className="mb-1.5 text-xs font-medium text-fg-muted">All runs of this experiment</p>
                <ul className="space-y-1 text-sm">
                  {run.sibling_runs.map((s) => (
                    <li key={s.id}>
                      <Link to={`/app/runs/${s.id}`} className={cn("hover:text-accent-text", s.id === run.id && "font-semibold")}>
                        Run #{s.run_number}
                      </Link>{" "}
                      <span className="text-xs text-fg-muted">
                        {s.status} · {formatDateTime(s.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Configuration (frozen for this run)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 text-sm md:grid-cols-3">
          <ConfigBlock
            title="Target model"
            rows={[
              ["Model", c.target_model.name],
              ["Digest", shortDigest(c.target_model.digest)],
              ["Size", [c.target_model.parameter_size, c.target_model.quantization].filter(Boolean).join(" · ")],
              ["Temperature", c.target.temperature],
              ["Max tokens", c.target.max_tokens],
              ["Context", c.target.num_ctx ?? "model default"],
              ["Seed", c.target.seed ?? "none"],
              ["System prompt", c.target.system_prompt ? "yes" : "none"],
              ["Thinking", thinkLabel(c.target.think, c.target_model.supports_thinking)],
            ]}
          />
          <ConfigBlock
            title="Judge model"
            rows={[
              ["Model", c.judge_model.name],
              ["Digest", shortDigest(c.judge_model.digest)],
              ["Size", [c.judge_model.parameter_size, c.judge_model.quantization].filter(Boolean).join(" · ")],
              ["Temperature", c.judge.temperature],
              ["Max tokens", c.judge.max_tokens],
              ["Thinking", thinkLabel(c.judge.think, c.judge_model.supports_thinking)],
              ["Prompt template", c.prompt_template_version],
            ]}
          />
          <ConfigBlock
            title="Dataset & execution"
            rows={[
              ["Dataset", `${c.dataset.name} v${c.dataset.version}${c.dataset.is_sample ? " (sample)" : ""}`],
              ["Checksum", shortDigest(c.dataset.checksum_sha256)],
              ["Rows used", `${c.case_count} of ${c.dataset.row_count}`],
              ["Criteria", c.criteria.join(", ")],
              ["Retries", c.execution.max_retries],
              ["Timeout", `${c.execution.timeout_s} s`],
              ["Ollama", c.ollama_version],
            ]}
          />
        </CardContent>
      </Card>

      <div className="flex gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <p>
          <span className="font-medium">These verdicts come from an automated judge and haven't been checked against human labels yet.</span>{" "}
          <span className="text-fg-muted">The Judge Reliability Lab lets you label a sample blind and measure how far to trust them.</span>
        </p>
      </div>
      <GateCard run={run} />
    </div>
  );
}

function ConfigBlock({ title, rows }: { title: string; rows: [string, unknown][] }) {
  return (
    <div>
      <p className="mb-2 text-sm font-medium text-fg-muted">{title}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-fg-muted">{k}</dt>
            <dd className="truncate font-mono text-xs leading-5" title={String(v ?? "")}>
              {String(v ?? "—") || "—"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function thinkLabel(mode: string | undefined, supports: boolean | null | undefined): string {
  if (supports !== true) return supports === false ? "not supported" : "n/a";
  return mode === "on" ? "on" : mode === "default" ? "model default" : "off";
}
