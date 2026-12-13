import { ChevronDown, ChevronLeft, ChevronRight, Lock, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { VerdictBadge } from "@/components/data/StatusBadge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useCase } from "@/lib/evalQueries";
import { formatMs, shortDigest } from "@/lib/format";
import type { CaseDetail, ModelResponseRec } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Full evidence for one test case. Shared component: later modules open it too.
 *  Arrow keys (← / →) move between cases within the current filter. */
export function CaseInspector({
  runId,
  caseId,
  verdictFilter,
  onNavigate,
  onClose,
}: {
  runId: string;
  caseId: string | null;
  verdictFilter: string;
  onNavigate: (id: string) => void;
  onClose: () => void;
}) {
  const { data: c, isLoading, error } = useCase(runId, caseId, verdictFilter === "pending" ? "" : verdictFilter);

  useEffect(() => {
    if (!caseId) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (e.key === "ArrowLeft" && c?.prev_id) onNavigate(c.prev_id);
      if (e.key === "ArrowRight" && c?.next_id) onNavigate(c.next_id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [caseId, c, onNavigate]);

  return (
    <Sheet open={!!caseId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent aria-describedby="case-desc">
        <header className="flex items-center gap-3 border-b border-border px-5 py-3">
          <SheetTitle className="text-base font-semibold">Case {c ? `#${c.idx + 1}` : ""}</SheetTitle>
          {c && <VerdictBadge verdict={c.verdict} />}
          <SheetDescription id="case-desc" className="sr-only">
            Prompt, response, judge verdicts and raw model calls for this test case.
          </SheetDescription>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" disabled={!c?.prev_id} onClick={() => c?.prev_id && onNavigate(c.prev_id)} aria-label="Previous case">
              <ChevronLeft />
            </Button>
            <Button variant="ghost" size="icon" disabled={!c?.next_id} onClick={() => c?.next_id && onNavigate(c.next_id)} aria-label="Next case">
              <ChevronRight />
            </Button>
            <SheetClose asChild>
              <Button variant="ghost" size="icon" aria-label="Close inspector">
                <X />
              </Button>
            </SheetClose>
          </div>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {isLoading && <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />}
          {error && <p className="text-sm text-error">{error.message}</p>}
          {c && <CaseBody c={c} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Block({ title, children, mono, tone }: { title: string; children: React.ReactNode; mono?: boolean; tone?: "accent" | "cyan" }) {
  return (
    <section>
      <h3 className={cn("mb-1.5 text-sm font-medium text-fg-muted", tone === "accent" && "text-accent-text", tone === "cyan" && "text-cyan")}>{title}</h3>
      <div className={cn("whitespace-pre-wrap break-words rounded-md border border-border bg-surface p-3 text-sm", mono && "font-mono text-xs")}>{children}</div>
    </section>
  );
}

function CaseBody({ c }: { c: CaseDetail }) {
  const target = [...c.responses].reverse().find((r) => r.role === "target");
  return (
    <>
      <p className="font-mono text-xs text-fg-muted">id {c.id}</p>
      <Block title="Prompt">{c.prompt}</Block>
      {c.expected && <Block title="Reference answer">{c.expected}</Block>}
      {c.context && <Block title="Reference context">{c.context}</Block>}

      <section>
        <h3 className="mb-1.5 flex items-center gap-2 text-sm font-medium text-accent-text">
          Target response
          {target && (
            <span className="font-mono font-normal normal-case text-fg-muted">
              {target.model} · {formatMs(target.latency_ms)}
              {target.output_tokens != null && ` · ${target.output_tokens} tokens`}
            </span>
          )}
          {target?.done_reason === "length" && (
            <span className="rounded border border-warning/40 px-1.5 py-px font-normal normal-case text-warning">hit token limit</span>
          )}
        </h3>
        {target?.thinking && <ThinkingBlock text={target.thinking} />}
        {c.target_output != null ? (
          <div className="whitespace-pre-wrap break-words rounded-md border border-accent/30 bg-accent/5 p-3 text-sm">{c.target_output || <em className="text-fg-muted">(empty response)</em>}</div>
        ) : (
          <p className={cn("rounded-md border border-dashed border-border p-3 text-sm", c.error ? "text-error" : "text-fg-muted")}>{c.error ?? "Not answered yet."}</p>
        )}
      </section>

      <section>
        <h3 className="mb-1.5 text-sm font-medium text-cyan">Judge verdicts</h3>
        {c.judgements.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-3 text-sm text-fg-muted">{c.status === "skipped" ? "Skipped." : "Not judged yet."}</p>
        ) : (
          <div className="space-y-2">
            {c.judgements.map((j) => (
              <div key={j.criterion} className="rounded-md border border-cyan/25 bg-cyan/5 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium capitalize">{j.criterion.replace("_", " ")}</span>
                  <VerdictBadge verdict={j.verdict} />
                  {j.confidence != null && (
                    <span className="text-xs text-fg-muted" title="Self-reported by the judge. Not a calibrated probability.">
                      self-reported confidence {j.confidence.toFixed(2)}
                    </span>
                  )}
                  {j.token_confidence != null && (
                    <span
                      className="text-xs text-fg-muted"
                      title="How much of the judge's probability went to this verdict rather than the other one, read from its tokens."
                    >
                      token probability {j.token_confidence.toFixed(2)}
                    </span>
                  )}
                  {j.parse_status === "repaired" && <span className="text-xs text-warning">needed a repair prompt</span>}
                  {j.parse_status === "failed" && <span className="text-xs text-warning">output unparseable</span>}
                </div>
                {j.rationale && <p className="mt-1.5 text-fg-muted">{j.rationale}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-md border border-dashed border-border p-3 text-sm">
        <h3 className="flex items-center gap-2 text-sm font-medium text-fg-muted">
          <Lock className="size-3.5" aria-hidden="true" /> Human verdict
        </h3>
        <HumanLabels c={c} />
      </section>

      {Object.keys(c.metadata).length > 0 && (
        <Block title="Metadata" mono>
          {Object.entries(c.metadata).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n")}
        </Block>
      )}

      <section>
        <h3 className="mb-1.5 text-sm font-medium text-fg-muted">Execution details ({c.responses.length} model calls)</h3>
        <div className="space-y-1.5">
          {c.responses.map((r) => (
            <CallDetails key={r.id} r={r} />
          ))}
        </div>
      </section>
    </>
  );
}

function CallDetails({ r }: { r: ModelResponseRec }) {
  const [open, setOpen] = useState(false);
  const label = r.role === "target" ? "Target" : r.role === "judge" ? `Judge · ${r.criterion}` : `Judge repair · ${r.criterion}`;
  return (
    <div className="rounded-md border border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2 text-left text-xs">
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        <span className="font-medium">{label}</span>
        {r.attempt > 1 && <span className="text-warning">attempt {r.attempt}</span>}
        {r.error ? <span className="truncate text-error">{r.error}</span> : <span className="text-fg-muted">{formatMs(r.latency_ms)}</span>}
        <span className="ml-auto font-mono text-fg-muted">{r.model}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border p-3 text-xs">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono">
            <dt className="text-fg-muted">digest</dt>
            <dd>{shortDigest(r.model_digest)}</dd>
            <dt className="text-fg-muted">tokens</dt>
            <dd>
              {r.prompt_tokens ?? "—"} in / {r.output_tokens ?? "—"} out
            </dd>
            <dt className="text-fg-muted">timing</dt>
            <dd>
              total {formatMs(r.latency_ms)} · load {formatMs(r.load_ms)} · generate {formatMs(r.eval_ms)}
            </dd>
            <dt className="text-fg-muted">finish</dt>
            <dd>{r.done_reason === "length" ? "hit token limit" : (r.done_reason ?? "—")}</dd>
            {r.request.think != null && (
              <>
                <dt className="text-fg-muted">think</dt>
                <dd>{String(r.request.think)}</dd>
              </>
            )}
            <dt className="text-fg-muted">options</dt>
            <dd>{JSON.stringify(r.request.options)}</dd>
            <dt className="text-fg-muted">time</dt>
            <dd>{new Date(r.created_at).toLocaleString()}</dd>
          </dl>
          {r.request.messages.map((m, i) => (
            <div key={i}>
              <p className="font-mono text-fg-muted">{m.role}</p>
              <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2">{m.content}</pre>
            </div>
          ))}
          {r.thinking && (
            <div>
              <p className="font-mono text-fg-muted">hidden reasoning</p>
              <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2 text-fg-muted">{r.thinking}</pre>
            </div>
          )}
          <div>
            <p className="font-mono text-fg-muted">raw output</p>
            <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2">{r.text ?? r.error ?? "—"}</pre>
          </div>
        </div>
      )}
    </div>
  );
}

function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-2 rounded-md border border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-fg-muted">
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        Hidden reasoning ({text.length.toLocaleString()} chars) — not shown to the judge
      </button>
      {open && <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-border p-3 text-xs text-fg-muted">{text}</pre>}
    </div>
  );
}

function HumanLabels({ c }: { c: CaseDetail }) {
  const labels = (c.human_labels ?? []).filter((h) => !h.is_recheck);
  if (labels.length === 0)
    return (
      <p className="mt-1 text-fg-muted">
        Not labeled. Label it blind in the{" "}
        <Link to={`/app/reliability?run=${c.run_id}`} className="text-accent-text hover:underline">
          Judge Reliability Lab
        </Link>
        . Since you've now seen the judge's verdict here, a label you enter for this case will be marked unblinded. Labels are never copied from the judge.
      </p>
    );
  return (
    <ul className="mt-1 space-y-1">
      {labels.map((h) => (
        <li key={h.id}>
          <span className="font-mono text-xs text-fg-muted">{h.criterion}</span>: <strong className="capitalize">{h.verdict}</strong>
          {!h.blinded && <span className="ml-2 text-xs text-warning">unblinded</span>}
          {h.notes && <span className="ml-2 text-fg-muted">— {h.notes}</span>}
        </li>
      ))}
    </ul>
  );
}
