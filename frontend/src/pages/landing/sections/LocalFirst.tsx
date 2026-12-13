import { useReducedMotion } from "@/hooks/useReducedMotion";
import { motion } from "framer-motion";
import { Section, SectionHeading } from "../Reveal";
import { Tilt } from "@/components/visual/Tilt";

/** Facts about how JudgeTrust runs. Each one is true of the software, not a usage figure. */
const FACTS = [
  { value: "0", label: "paid APIs or cloud accounts. Your datasets, responses and labels stay on your machine." },
  { value: "CPU", label: "inference through Ollama. Small 1–3B models are the practical range on a normal laptop." },
  { value: "1", label: "model loaded at a time, so a 16 GB machine doesn't run out of memory mid-run." },
  { value: "1 file", label: "of SQLite holds every run, with its config, model digests, dataset checksum and seed." },
];

const STACK = ["React", "TypeScript", "Three.js", "FastAPI", "SQLAlchemy", "SQLite", "Ollama", "SciPy", "scikit-learn"];

export function LocalFirst() {
  const reduced = useReducedMotion();
  return (
    <Section id="local">
      <SectionHeading eyebrow="Technology" title="Local-first, by design.">
        Slow runs show real progress, and small samples come with a warning instead of a clean-looking number.
      </SectionHeading>
      <ul className="mt-16 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {FACTS.map((f, i) => (
          <Tilt as="li" key={f.value} className="rounded-[1.5rem]">
            <motion.div
              className="h-full rounded-[1.5rem] border border-border bg-surface/60 p-7 backdrop-blur-sm"
              initial={reduced ? false : { opacity: 0, rotateY: 80 }}
              whileInView={{ opacity: 1, rotateY: 0 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.8, delay: i * 0.1, ease: [0.22, 1, 0.36, 1] }}
              style={{ transformPerspective: 900 }}
            >
              <p className="jt-display text-5xl text-accent-text">{f.value}</p>
              <p className="mt-4 text-sm leading-relaxed text-fg-muted">{f.label}</p>
            </motion.div>
          </Tilt>
        ))}
      </ul>
      <ul className="mt-10 flex flex-wrap gap-2" aria-label="Built with">
        {STACK.map((s) => (
          <li key={s} className="rounded-full border border-border px-3.5 py-1.5 text-sm text-fg-muted">
            {s}
          </li>
        ))}
      </ul>
    </Section>
  );
}
