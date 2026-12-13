import { useReducedMotion } from "@/hooks/useReducedMotion";
import { motion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import { Section, SectionHeading } from "../Reveal";

const STAGES = [
  ["Import", "Upload CSV or JSON, map columns, preview and validate."],
  ["Configure", "Pick target and judge models, criteria and settings."],
  ["Preflight", "Checks models are installed and the dataset parses before anything runs."],
  ["Execute", "Runs in the background. Progress is real, and results are saved case by case."],
  ["Inspect", "Open any case: prompt, response, verdict, rationale, timings."],
  ["Verify", "Label a sample blind and see where the judge disagrees with you."],
];

export function Workflow() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 80%", "end 55%"] });
  const scaleX = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <Section id="workflow">
      <SectionHeading eyebrow="Evaluation workflow" title="From dataset to a result you can defend." />
      <div ref={ref} className="relative mt-16">
        {/* The rail fills with light as you scroll through the stages. */}
        <div className="absolute left-0 right-0 top-[5px] hidden h-px bg-border lg:block" aria-hidden="true">
          <motion.div
            style={{ scaleX }}
            className="h-full origin-left bg-accent shadow-[0_0_12px_1px_var(--accent)]"
          />
        </div>
        <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-6 lg:gap-6">
          {STAGES.map(([title, text], i) => (
            <motion.li
              key={title}
              className="relative"
              initial={reduced ? false : { opacity: 0, rotateY: -70, x: -20 }}
              whileInView={{ opacity: 1, rotateY: 0, x: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.7, delay: i * 0.09, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformPerspective: 800, transformOrigin: "left center" }}
            >
              <span className="relative z-10 block size-[11px] rounded-full border border-accent bg-bg" aria-hidden="true" />
              <p className="tabular mt-6 text-sm text-accent-text">Step {i + 1}</p>
              <h3 className="mt-1 text-lg tracking-tight">{title}</h3>
              <p className="mt-2 text-sm text-fg-muted">{text}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </Section>
  );
}
