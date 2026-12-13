import { AnimatePresence, motion } from "framer-motion";
import { EyeOff } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { Section, SectionHeading } from "../Reveal";
import { Tilt } from "@/components/visual/Tilt";

const STEPS = [
  { title: "Run your model", text: "Pick a dataset and a local target model. JudgeTrust collects every response." },
  { title: "Let a judge grade it", text: "A judge model scores each response on the criteria you choose, with its reasoning saved." },
  { title: "Check a sample yourself", text: "Label cases blind, without seeing the judge's verdict, so your labels stay independent." },
  { title: "Measure the judge", text: "See agreement, kappa and confidence intervals, with sample sizes shown, and where the judge goes wrong." },
];

/** Every panel below is an example. Nothing here is live data. */
const ROWS = [
  { q: "What is the capital of Australia?", a: "Canberra.", ms: "1.8 s" },
  { q: "Is 91 a prime number?", a: "Yes, 91 is prime.", ms: "2.6 s" },
  { q: "Who wrote 'Pride and Prejudice'?", a: "Jane Austen wrote it in 1813.", ms: "2.1 s" },
];

function RunPanel() {
  return (
    <ul className="divide-y divide-border">
      {ROWS.map((r) => (
        <li key={r.q} className="grid gap-1 py-4 first:pt-0 last:pb-0">
          <p className="text-sm text-fg-muted">{r.q}</p>
          <div className="flex items-baseline justify-between gap-4">
            <p>{r.a}</p>
            <span className="tabular shrink-0 text-xs text-fg-muted">{r.ms}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function JudgePanel() {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-fg-muted">{ROWS[1].q}</p>
        <p className="mt-1">{ROWS[1].a}</p>
      </div>
      <div className="rounded-xl border border-border bg-bg/60 p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm text-fg-muted">Correctness</span>
          <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-sm font-medium text-success">Pass</span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-fg-muted">
          “The answer is stated clearly and matches the question.”
        </p>
        <p className="mt-3 text-xs text-fg-muted">
          Token confidence <span className="tabular text-fg">0.91</span>
        </p>
      </div>
      <p className="text-sm text-fg-muted">The judge is confident. It is also wrong: 91 is 7 × 13.</p>
    </div>
  );
}

/** A working blind-label demo: the verdict stays hidden until you pick. */
function LabelPanel() {
  const [pick, setPick] = useState<"Pass" | "Fail" | null>(null);
  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm text-fg-muted">{ROWS[1].q}</p>
        <p className="mt-1">{ROWS[1].a}</p>
      </div>
      {pick ? (
        <div className="rounded-xl border border-border bg-bg/60 p-4 text-sm">
          <p>
            You said <strong className="font-medium">{pick}</strong>. The judge said{" "}
            <strong className="font-medium">Pass</strong>.
          </p>
          <p className={cn("mt-2", pick === "Fail" ? "text-error" : "text-fg-muted")}>
            {pick === "Fail"
              ? "A false pass: the judge missed a real failure. This case goes into the disagreement list."
              : "You agree with the judge here. (91 = 7 × 13, so it isn't prime.)"}
          </p>
          <button type="button" onClick={() => setPick(null)} className="mt-3 text-sm text-violet underline-offset-4 hover:underline">
            Try again
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border p-4">
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <EyeOff className="size-4" aria-hidden="true" /> Judge verdict hidden until you submit
          </p>
          <div className="mt-4 flex gap-2">
            {(["Pass", "Fail"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setPick(v)}
                className="rounded-full border border-border px-5 py-2 text-sm hover:border-accent hover:text-accent-text"
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MeasurePanel() {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-fg-muted">Agreement with you</span>
          <span className="tabular text-sm text-fg-muted">n = 40 labelled</span>
        </div>
        <p className="jt-display tabular mt-2 text-6xl">85%</p>
        {/* The interval, drawn to scale on 0–100%. */}
        <div className="relative mt-4 h-1.5 rounded-full bg-surface-2" aria-label="95% interval 71% to 93%" role="img">
          <div className="absolute inset-y-0 rounded-full bg-accent/40" style={{ left: "71%", right: "7%" }} />
          <div className="absolute -top-1 size-3.5 -translate-x-1/2 rounded-full bg-accent" style={{ left: "85%" }} />
        </div>
        <p className="tabular mt-2 text-xs text-fg-muted">95% interval: 71% to 93%</p>
      </div>
      <dl className="grid grid-cols-2 gap-4 border-t border-border pt-5 text-sm">
        <div>
          <dt className="text-fg-muted">Cohen's kappa</dt>
          <dd className="tabular mt-1 text-lg">0.68</dd>
        </div>
        <div>
          <dt className="text-fg-muted">False passes</dt>
          <dd className="tabular mt-1 text-lg text-error">4 of 40</dd>
        </div>
      </dl>
      <p className="text-sm text-fg-muted">
        <span className="mr-1.5 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">Limited evidence</span>
        40 labels is a start. Under 20, or under 5 of either verdict, this says “insufficient evidence” instead.
      </p>
    </div>
  );
}

const PANELS = [RunPanel, JudgePanel, LabelPanel, MeasurePanel];

export function HowItWorks() {
  const [step, setStep] = useState(0);
  const Panel = PANELS[step];
  return (
    <Section id="how" className="border-y border-border bg-surface/40">
      <SectionHeading eyebrow="How it works" title="Evaluate the model. Then evaluate the evaluator." />
      <div className="mt-16 grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
        <div role="tablist" aria-label="Steps" aria-orientation="vertical" className="flex flex-col">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              role="tab"
              id={`how-tab-${i}`}
              aria-selected={step === i}
              aria-controls="how-panel"
              onClick={() => setStep(i)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") setStep((step + 1) % STEPS.length);
                if (e.key === "ArrowUp") setStep((step - 1 + STEPS.length) % STEPS.length);
              }}
              className={cn(
                "group grid grid-cols-[2.5rem_1fr] border-t border-border py-6 text-left transition-colors last:border-b",
                step === i ? "text-fg" : "text-fg-muted hover:text-fg",
              )}
            >
              <span className={cn("tabular pt-1 text-sm", step === i && "text-accent-text")}>{i + 1}</span>
              <span>
                <span className="block text-xl tracking-tight sm:text-2xl">{s.title}</span>
                {step === i && <span className="mt-2 block max-w-md text-[0.95rem] text-fg-muted">{s.text}</span>}
              </span>
            </button>
          ))}
        </div>

        <Tilt className="self-start rounded-[1.5rem]" max={5}>
        <div
          id="how-panel"
          role="tabpanel"
          aria-labelledby={`how-tab-${step}`}
          className="relative overflow-hidden rounded-[1.5rem] border border-border bg-surface p-6 sm:p-8"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full bg-[radial-gradient(closest-side,var(--glow),transparent)]"
          />
          <div className="relative mb-6 flex items-center justify-between text-xs text-fg-muted">
            <span className="text-sm text-fg">{STEPS[step].title}</span>
            <span className="rounded-full border border-border px-2.5 py-1">example data</span>
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              className="relative"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <Panel />
            </motion.div>
          </AnimatePresence>
        </div>
        </Tilt>
      </div>
    </Section>
  );
}
