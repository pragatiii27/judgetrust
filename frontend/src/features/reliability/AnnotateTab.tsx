import { ArrowRight, CheckCircle2, Crosshair, Eye, EyeOff, HelpCircle, Inbox, Shuffle, Undo2, Users, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/field";
import {
  type HumanVerdict,
  type JudgeInfo,
  type QueueItem,
  type QueueStrategy,
  type ReliabilityScope,
  type SubmitResult,
  useDeleteLabel,
  useQueue,
  useRefreshReliability,
  useRevealJudge,
  useSubmitLabel,
} from "@/lib/reliability";
import { useTeam } from "@/lib/team";
import { cn } from "@/lib/utils";

const CHOICES: { v: HumanVerdict; label: string; key: string; icon: typeof CheckCircle2; tone: string }[] = [
  { v: "pass", label: "Pass", key: "1", icon: CheckCircle2, tone: "border-success/50 text-success hover:bg-success/10" },
  { v: "fail", label: "Fail", key: "2", icon: XCircle, tone: "border-error/50 text-error hover:bg-error/10" },
  { v: "uncertain", label: "Unsure", key: "3", icon: HelpCircle, tone: "border-border text-fg-muted hover:bg-surface-2" },
];

export function AnnotateTab({
  scope,
  mode,
  setMode,
}: {
  scope: ReliabilityScope;
  mode: "label" | "recheck";
  setMode: (m: "label" | "recheck") => void;
}) {
  const [strategy, setStrategy] = useState<QueueStrategy>("random");
  const { data: team } = useTeam();
  const hasTeam = !!team && (team.role === "labeller" || team.members.length > 0);
  const { data: q, isLoading, refetch } = useQueue(scope, mode, strategy);
  const refresh = useRefreshReliability();
  const [result, setResult] = useState<SubmitResult | null>(null);

  const next = async () => {
    setResult(null);
    await refetch();
    refresh();
  };

  if (isLoading || !q) return <div className="h-72 animate-pulse rounded-lg bg-surface" aria-busy="true" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="radiogroup" aria-label="Queue" className="inline-flex rounded-md border border-border p-0.5 text-sm">
          {(["label", "recheck"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => {
                setResult(null);
                setMode(m);
              }}
              className={cn("rounded px-3 py-1", mode === m ? "bg-surface-2 font-medium" : "text-fg-muted hover:text-fg")}
            >
              {m === "label" ? "New items" : "Re-checks"}
            </button>
          ))}
        </div>
        {mode === "label" && (
          <div role="radiogroup" aria-label="Order" className="inline-flex rounded-full border border-border p-1 text-sm">
            {(
              [
                ["random", Shuffle, "Fair sample"],
                ["targeted", Crosshair, "Likely mistakes first"],
                ["overlap", Users, "Teammates' items"],
              ] as const
            )
              .filter(([s]) => s !== "overlap" || hasTeam)
              .map(([s, Icon, label]) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={strategy === s}
                onClick={() => {
                  setResult(null);
                  setStrategy(s);
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1",
                  strategy === s ? "bg-accent font-medium text-accent-fg" : "text-fg-muted hover:text-fg",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        )}
        <p className="text-sm text-fg-muted" aria-live="polite">
          {mode === "label" ? (
            <>
              <span className="font-mono text-fg">{q.labeled}</span> of <span className="font-mono">{q.total}</span> labeled ·{" "}
              <span className="font-mono">{q.remaining}</span> left
            </>
          ) : (
            <>
              <span className="font-mono text-fg">{q.remaining}</span> re-checks waiting
            </>
          )}
        </p>
      </div>

      {mode === "label" && (
        <p className="rounded-xl border border-border bg-surface-2/50 px-4 py-3 text-sm text-fg-muted">
          {strategy === "random" ? (
            <>
              <strong className="font-medium text-fg">Fair sample.</strong> Items come in a fixed random order, so these labels
              give unbiased numbers. They're what the Metrics tab uses.
            </>
          ) : strategy === "overlap" ? (
            <>
              <strong className="font-medium text-fg">Teammates' items.</strong> Only items someone else already labelled, in the
              same fair order, so the Team tab can compare your labels with theirs. You won't see their labels.
            </>
          ) : (
            <>
              <strong className="font-medium text-fg">Likely mistakes first.</strong> Items where two judges disagreed or the judge
              seemed unsure come first, so you find judge errors with fewer labels. They aren't a fair sample, so the Metrics tab
              counts them as errors found, never in the rates.
              {q.flagged != null && ` ${q.flagged} unlabeled item(s) are flagged.`}
            </>
          )}
        </p>
      )}

      {result ? (
        <ResultPanel result={result} onNext={next} onUndone={next} />
      ) : q.item ? (
        <>
          {strategy === "targeted" && q.reason && mode === "label" && (
            <p className="flex items-center gap-2 text-sm text-accent-text">
              <Crosshair className="size-4" aria-hidden="true" /> {q.reason}
            </p>
          )}
          <LabelCard
            key={`${q.item.test_case_id}:${q.item.criterion.id}`}
            item={q.item}
            selection={mode === "label" && strategy === "targeted" ? "targeted" : "random"}
            onDone={setResult}
          />
        </>
      ) : q.total === 0 && mode === "label" ? (
        <EmptyState icon={Inbox} title="Nothing to label yet" action={<Button asChild><Link to="/app/evaluations/new">New evaluation</Link></Button>}>
          Run an evaluation first. Every case the judge grades shows up here for a blind human label.
        </EmptyState>
      ) : mode === "recheck" ? (
        <EmptyState icon={Inbox} title="No re-checks waiting">
          Queue some from the Consistency tab. You'll label a random set of items again, without seeing your first answer.
        </EmptyState>
      ) : (
        <EmptyState icon={CheckCircle2} title="All labeled">
          Every judged item in this scope has your label. See how the judge did in the Metrics tab.
        </EmptyState>
      )}
    </div>
  );
}

function LabelCard({
  item,
  selection,
  onDone,
}: {
  item: QueueItem;
  selection: "random" | "targeted";
  onDone: (r: SubmitResult) => void;
}) {
  const submit = useSubmitLabel();
  const reveal = useRevealJudge();
  const [notes, setNotes] = useState("");
  const [shown, setShown] = useState<JudgeInfo | null>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const send = (verdict: HumanVerdict) => {
    if (submit.isPending) return;
    submit.mutate(
      { test_case_id: item.test_case_id, criterion: item.criterion.id, verdict, notes, selection },
      { onSuccess: onDone },
    );
  };

  // 1 / 2 / 3 label the item, unless you're typing a note.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const c = CHOICES.find((x) => x.key === e.key);
      if (c) {
        e.preventDefault();
        send(c.v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-fg-muted">
          <span>
            {item.run_label} · case {item.case_idx + 1}
          </span>
          {item.is_recheck && <span className="rounded border border-cyan/40 px-1.5 py-px text-cyan">Re-check: label it fresh</span>}
        </div>

        <div className="rounded-md border border-accent/30 bg-accent/5 p-3">
          <p className="text-sm font-medium text-accent-text">Criterion: {item.criterion.name}</p>
          <p className="mt-1 text-sm">{item.criterion.description}</p>
        </div>

        <Field title="Prompt">{item.prompt}</Field>
        {item.expected && <Field title="Reference answer">{item.expected}</Field>}
        {item.context && <Field title="Reference context">{item.context}</Field>}
        <Field title="Response to grade" strong>
          {item.response || <em className="text-fg-muted">(empty response)</em>}
        </Field>

        <div>
          <label htmlFor="label-notes" className="text-sm font-medium text-fg-muted">
            Notes (optional)
          </label>
          <Textarea id="label-notes" ref={notesRef} rows={2} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why? Useful when you review disagreements later." />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {CHOICES.map((c) => (
            <button
              key={c.v}
              type="button"
              onClick={() => send(c.v)}
              disabled={submit.isPending}
              className={cn("inline-flex h-10 min-w-28 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium disabled:opacity-50", c.tone)}
            >
              <c.icon className="size-4" aria-hidden="true" />
              {c.label}
              <kbd className="ml-1 rounded border border-current/30 px-1 font-mono text-[10px] opacity-70">{c.key}</kbd>
            </button>
          ))}
          <span className="ml-auto" />
          {!shown && !item.is_recheck && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => reveal.mutate({ test_case_id: item.test_case_id, criterion: item.criterion.id }, { onSuccess: setShown })}
              disabled={reveal.isPending}
            >
              <Eye className="size-4" aria-hidden="true" /> Show judge first
            </Button>
          )}
        </div>
        {submit.error && <p className="text-sm text-error">{submit.error.message}</p>}

        {shown ? (
          <div className="rounded-md border border-warning/40 bg-warning/5 p-3 text-sm" role="status">
            <p className="font-medium text-warning">Judge said: {shown.verdict}</p>
            {shown.rationale && <p className="mt-1 text-fg-muted">{shown.rationale}</p>}
            <p className="mt-2 text-xs text-fg-muted">This label will be marked as <strong>unblinded</strong> and left out of metrics by default, because it may lean on the judge.</p>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-fg-muted">
            <EyeOff className="size-3.5" aria-hidden="true" />
            The judge's verdict is hidden until you submit. Your label is never copied from it.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ResultPanel({ result, onNext, onUndone }: { result: SubmitResult; onNext: () => void; onUndone: () => void }) {
  const del = useDeleteLabel();
  const { annotation: a, judge: j, agreed, first_label: first } = result;
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => nextRef.current?.focus(), []);
  return (
    <Card>
      <CardContent className="space-y-3 p-5" role="status" aria-live="polite">
        <p className="text-sm">
          Saved. You said <Verdict v={a.verdict} />.
          {!a.blinded && <span className="ml-2 text-xs text-warning">(unblinded)</span>}
        </p>
        {first && (
          <p className="text-sm text-fg-muted">
            First time you said <Verdict v={first.verdict} />
            {first.verdict === a.verdict ? " (consistent)." : " (you changed your mind)."}
          </p>
        )}
        <div className={cn("rounded-md border p-3 text-sm", agreed === false ? "border-error/40 bg-error/5" : agreed ? "border-success/40 bg-success/5" : "border-border")}>
          <p>
            Judge ({j.model}) said <Verdict v={j.verdict} />
            {agreed === true && " — you agree."}
            {agreed === false && " — you disagree."}
            {agreed === null && " — not compared (an unsure label or an undecided judge)."}
          </p>
          {j.rationale && <p className="mt-1 text-fg-muted">{j.rationale}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button ref={nextRef} onClick={onNext}>
            Next <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
          <Button variant="ghost" onClick={() => del.mutate(a.id, { onSuccess: onUndone })} disabled={del.isPending}>
            <Undo2 className="size-4" aria-hidden="true" /> Undo
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Verdict({ v }: { v: string }) {
  const tone = v === "pass" ? "text-success" : v === "fail" ? "text-error" : "text-fg-muted";
  return <strong className={cn("font-semibold capitalize", tone)}>{v}</strong>;
}

function Field({ title, children, strong }: { title: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <section>
      <h2 className="mb-1 text-sm font-medium text-fg-muted">{title}</h2>
      <div className={cn("whitespace-pre-wrap break-words rounded-md border p-3 text-sm", strong ? "border-accent/30 bg-surface" : "border-border")}>{children}</div>
    </section>
  );
}
