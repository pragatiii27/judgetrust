import { Beaker, FlaskConical, GitCompareArrows, History, Scale, ShieldAlert } from "lucide-react";
import { useMotionValueEvent, useScroll } from "framer-motion";
import { useRef, useState } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { Section, SectionHeading } from "../Reveal";

const CAPS = [
  { icon: Scale, title: "Judge Reliability Lab", text: "Blind human labelling, agreement metrics, calibration and bias checks. The core of JudgeTrust." },
  { icon: FlaskConical, title: "Evaluations", text: "CSV or JSON datasets, your own criteria, background runs with live progress, and an inspector for every case." },
  { icon: ShieldAlert, title: "Security testing", text: "Prompt injection, jailbreak and leakage tests. Import garak reports, or run Promptfoo where it's installed." },
  { icon: GitCompareArrows, title: "Model comparison", text: "Compare models under the same conditions, with a warning when the comparison isn't fair." },
  { icon: Beaker, title: "Adaptive testing", text: "Check whether adaptive test generation finds real failures, or just chases the judge's mistakes." },
  { icon: History, title: "Reproducible history", text: "Every run keeps its config, model digests, dataset checksum and seed. Reruns link back to the original." },
];

/** The shared pipeline, bottom to top. Every module reads from these same layers. */
const LAYERS = [
  { name: "Dataset", text: "Your prompts and reference answers, with a checksum so a rerun uses exactly the same rows." },
  { name: "Target response", text: "What the model you're testing said, with timings and the exact settings it ran with." },
  { name: "Judge verdict", text: "Pass or fail from the judge model, its reasoning, and how confident it said it was." },
  { name: "Human label", text: "Your own pass or fail, given blind. Never copied from the judge." },
  { name: "Statistics", text: "Agreement, kappa and intervals, always with n, or “insufficient evidence”." },
];

/** A stack of glass plates you can tilt with the pointer. Hover or focus a layer to lift it out. */
function LayerStack() {
  const [active, setActive] = useState<number | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const reduced = useReducedMotion();
  // Scrolling through the section pulls the plates apart and turns the stack.
  const ref = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0.5);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    if (!reduced) setProgress(v);
  });
  const spread = (active === null ? 18 : 30) + progress * 56;
  const turn = (progress - 0.5) * 40;

  return (
    <figure
      ref={ref}
      className="relative"
      onPointerMove={(e) => {
        if (reduced || e.pointerType === "touch") return;
        const r = e.currentTarget.getBoundingClientRect();
        setTilt({ x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 });
      }}
      onPointerLeave={() => {
        setTilt({ x: 0, y: 0 });
        setActive(null);
      }}
    >
      <div className="relative h-[380px] w-full [perspective:1400px]" aria-hidden="true">
        <div
          className="absolute left-[42%] top-[52%] transition-transform duration-500 ease-out [transform-style:preserve-3d]"
          style={{ transform: `rotateX(${58 - tilt.y * 16}deg) rotateZ(${-38 + turn + tilt.x * 22}deg)` }}
        >
          {LAYERS.map((layer, i) => {
            const top = i === LAYERS.length - 1;
            const on = active === i;
            return (
              <div
                key={layer.name}
                onPointerEnter={() => setActive(i)}
                className="absolute -left-[130px] -top-[130px] size-[260px] rounded-[22px] border transition-[transform,box-shadow,border-color] duration-500 ease-out"
                style={{
                  transform: `translateZ(${i * spread + (on ? 34 : 0)}px)`,
                  borderColor: on
                    ? "var(--accent)"
                    : `color-mix(in oklab, var(--accent) ${18 + i * 12}%, transparent)`,
                  background: `linear-gradient(135deg, color-mix(in oklab, var(--accent) ${on ? 22 : 4 + i * 3}%, transparent), color-mix(in oklab, var(--surface) 55%, transparent))`,
                  boxShadow: on || (top && active === null) ? "0 0 60px -10px color-mix(in oklab, var(--accent) 60%, transparent)" : undefined,
                }}
              >
                {top && (
                  // Small bars on the top plate: the numbers everything else feeds.
                  <div className="absolute inset-10 flex items-end gap-3">
                    {[46, 72, 58, 88, 64].map((hgt, j) => (
                      <span key={j} className="flex-1 rounded-t-md bg-accent/70" style={{ height: `${hgt}%` }} />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <figcaption>
        <ol className="absolute inset-y-6 right-0 flex flex-col-reverse justify-between text-right text-sm">
          {LAYERS.map((layer, i) => (
            <li key={layer.name}>
              <button
                type="button"
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-describedby={active === i ? "layer-caption" : undefined}
                className={cn(
                  "rounded-full px-2.5 py-1 transition-colors",
                  active === i ? "bg-accent text-accent-fg" : "text-fg-muted hover:text-fg",
                )}
              >
                {layer.name}
              </button>
            </li>
          ))}
        </ol>
        <p id="layer-caption" aria-live="polite" className="mt-4 min-h-12 max-w-sm text-sm text-fg-muted">
          {active === null ? "Point at a layer to see what it holds." : LAYERS[active].text}
        </p>
      </figcaption>
    </figure>
  );
}

export function Capabilities() {
  return (
    <Section id="capabilities">
      <SectionHeading eyebrow="Capabilities" title="One pipeline, many questions.">
        Every module reuses the same five layers, so a judge you've checked in one place is the same judge
        everywhere else.
      </SectionHeading>
      <div className="mt-16 grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <LayerStack />
        <ul className="grid gap-x-10 sm:grid-cols-2">
          {CAPS.map((c, i) => (
            <li key={c.title} className={i === 0 ? "border-t border-accent/50 py-7 sm:col-span-2" : "border-t border-border py-7"}>
              <c.icon className={i === 0 ? "size-5 text-accent-text" : "size-5 text-fg-muted"} aria-hidden="true" />
              <h3 className={i === 0 ? "mt-4 text-2xl tracking-tight" : "mt-4 text-lg tracking-tight"}>{c.title}</h3>
              <p className="mt-2 max-w-md text-[0.95rem] text-fg-muted">{c.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
