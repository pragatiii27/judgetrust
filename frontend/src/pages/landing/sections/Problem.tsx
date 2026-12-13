import { useReducedMotion } from "@/hooks/useReducedMotion";
import { motion } from "framer-motion";
import { Section, SectionHeading } from "../Reveal";

const FAILURES = [
  { title: "Accepts wrong answers", text: "A confident but incorrect response passes, and nobody goes back to check a pass.", worst: true },
  { title: "Rejects correct answers", text: "A right answer gets marked wrong, so your model looks worse than it is." },
  { title: "Prefers longer answers", text: "Verbose responses score higher even when a short one is more accurate." },
  { title: "Position bias", text: "In side-by-side comparisons, whichever answer comes first tends to win." },
  { title: "Self-preference", text: "Judges can favour outputs from models similar to themselves." },
  { title: "Inconsistency", text: "Ask the same judge the same question twice and get two different verdicts." },
  { title: "Misleading confidence", text: "Stated confidence often has little to do with how often the judge is right." },
];

export function Problem() {
  const reduced = useReducedMotion();
  return (
    <Section id="problem">
      <div className="grid gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <SectionHeading eyebrow="Why this exists" title="Your AI judge can be wrong too.">
            Teams grade their LLM apps with another LLM more and more. If that judge is unreliable, every score built
            on it is too, and nobody notices.
          </SectionHeading>
        </div>
        <ul className="border-b border-border">
          {FAILURES.map((f) => (
            <motion.li
              key={f.title}
              className="grid origin-top gap-2 border-t border-border py-7 sm:grid-cols-[13rem_1fr] sm:gap-8"
              initial={reduced ? false : { opacity: 0, rotateX: -55, y: 24 }}
              whileInView={{ opacity: 1, rotateX: 0, y: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformPerspective: 900 }}
            >
              <h3 className="flex items-start gap-2.5 text-lg font-medium tracking-tight">
                <span
                  aria-hidden="true"
                  className={f.worst ? "mt-2.5 size-1.5 shrink-0 rounded-full bg-error" : "mt-2.5 size-1.5 shrink-0 rounded-full bg-fg-muted/50"}
                />
                {f.title}
              </h3>
              <p className="text-fg-muted">
                {f.worst && <span className="mr-1.5 font-medium text-error">Most costly.</span>}
                {f.text}
              </p>
            </motion.li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
