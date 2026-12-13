import { CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Section } from "../Reveal";
import { Tilt } from "@/components/visual/Tilt";

const CELLS = [
  { judge: "Pass", human: "Pass", label: "Agreement", tone: "success" },
  { judge: "Pass", human: "Fail", label: "False pass: the judge missed a real failure", tone: "error" },
  { judge: "Fail", human: "Pass", label: "False fail: a good answer got rejected", tone: "warning" },
  { judge: "Fail", human: "Fail", label: "Agreement", tone: "success" },
] as const;

const REPORTED = [
  "Number of human-labelled cases, with pass and fail counts",
  "Accuracy, precision, recall and F1, with the positive class stated",
  "Cohen's kappa, only when it's mathematically valid",
  "95% confidence intervals",
  "Calibration, only when the judge gives real probabilities",
  "Data limitations, written out",
];

export function ReliabilityShowcase() {
  return (
    <Section id="reliability" className="border-y border-border bg-surface/40">
      <div className="grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
        <div>
          <p className="jt-marker">Judge Reliability Lab</p>
          <h2 className="jt-display mt-5 text-4xl sm:text-5xl lg:text-[3.6rem]">Know when to trust the judge.</h2>
          <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-fg-muted">
            You label a sample yourself, without seeing the judge's answer first. JudgeTrust then compares the two
            and reports how much you can rely on the judge, including when there isn't enough evidence to say.
          </p>
          <ul className="mt-8 space-y-3">
            {REPORTED.map((r) => (
              <li key={r} className="flex gap-3 text-[0.95rem]">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden="true" />
                {r}
              </li>
            ))}
          </ul>
        </div>

        <Tilt className="rounded-[1.5rem]" max={5}>
          <figure className="rounded-[1.5rem] border border-border bg-surface p-6 sm:p-8">
            <figcaption className="mb-4 flex items-center justify-between text-xs text-fg-muted">
              <span className="font-medium text-fg">Judge vs. human</span>
              <span className="rounded-full border border-border px-2.5 py-1">illustration</span>
            </figcaption>
            <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-sm">
              <span />
              <span className="pb-1 text-center text-xs text-fg-muted">Human: Pass</span>
              <span className="pb-1 text-center text-xs text-fg-muted">Human: Fail</span>
              {(["Pass", "Fail"] as const).map((j) => (
                <div key={j} className="contents">
                  <span className="flex items-center pr-2 text-xs text-fg-muted">Judge: {j}</span>
                  {CELLS.filter((c) => c.judge === j).map((c) => (
                    <div
                      key={c.human}
                      className={cn(
                        "flex min-h-28 items-center justify-center rounded-xl border p-3 text-center text-xs font-medium",
                        c.tone === "success" && "border-success/30 bg-success/10 text-success",
                        c.tone === "error" && "border-error/30 bg-error/10 text-error",
                        c.tone === "warning" && "border-warning/30 bg-warning/10 text-warning",
                      )}
                    >
                      {c.label}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <p>
                <span className="font-medium">Insufficient evidence.</span>{" "}
                <span className="text-fg-muted">
                  With too few labelled cases, JudgeTrust says so instead of showing a confident-looking number.
                </span>
              </p>
            </div>
          </figure>
        </Tilt>
      </div>
    </Section>
  );
}
