import { motion, useScroll, useTransform } from "framer-motion";
import { useRef, useState } from "react";
import { NetworkView } from "@/components/three/NetworkView";
import { NodeInfoCard } from "@/components/three/NodeInfoCard";
import type { NodeId, NodeStates } from "@/components/three/networkModel";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { Section, SectionHeading } from "../Reveal";

/** Example states only. Clearly labelled; never shown inside the workspace. */
const STAGES: { id: string; label: string; flowing: boolean; states: NodeStates }[] = [
  {
    id: "setup",
    label: "Ready",
    flowing: false,
    states: {
      dataset: { status: "ready", detail: "Dataset validated." },
      target: { status: "ready", detail: "Target model installed." },
      judge: { status: "ready", detail: "Judge model installed." },
      engine: { status: "idle", detail: "Waiting for you to start a run." },
      human: { status: "idle", detail: "Nothing to label yet." },
      reliability: { status: "idle", detail: "No labels to compare against yet." },
    },
  },
  {
    id: "running",
    label: "Running",
    flowing: true,
    states: {
      dataset: { status: "ready", detail: "Feeding prompts to the engine." },
      target: { status: "running", detail: "Answering prompts one at a time." },
      judge: { status: "running", detail: "Grading each answer." },
      engine: { status: "running", detail: "Saving each case as it completes." },
      human: { status: "idle", detail: "Labelling opens once cases complete." },
      reliability: { status: "idle", detail: "No labels yet." },
    },
  },
  {
    id: "review",
    label: "Needs review",
    flowing: false,
    states: {
      dataset: { status: "ready", detail: "Dataset unchanged." },
      target: { status: "completed", detail: "All responses collected." },
      judge: { status: "completed", detail: "All responses graded." },
      engine: { status: "completed", detail: "Run finished." },
      human: { status: "attention", detail: "Cases are waiting for your blind labels." },
      reliability: { status: "attention", detail: "Insufficient evidence until more cases are labelled." },
    },
  },
  {
    id: "analysed",
    label: "Analysed",
    flowing: false,
    states: {
      dataset: { status: "ready", detail: "Dataset unchanged." },
      target: { status: "completed", detail: "All responses collected." },
      judge: { status: "completed", detail: "All responses graded." },
      engine: { status: "completed", detail: "Run finished." },
      human: { status: "completed", detail: "Labelled sample saved, with who labelled what and when." },
      reliability: { status: "completed", detail: "Agreement, intervals and disagreements are ready to inspect." },
    },
  },
];

export function ProductPreview() {
  const [stage, setStage] = useState(STAGES[0]);
  const [selected, setSelected] = useState<NodeId | null>(null);
  const [hovered, setHovered] = useState<NodeId | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  // The window tilts up into place as it scrolls in, like a lid opening.
  const { scrollYProgress } = useScroll({ target: frame, offset: ["start end", "start 35%"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [24, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);

  return (
    <Section id="preview" className="border-y border-border bg-surface/40">
      <SectionHeading eyebrow="Product preview" title="The whole system, at a glance.">
        In the workspace, this network shows the live state of your setup. Step through a run below to see how it
        responds.
      </SectionHeading>
      <div ref={frame} className="mt-16 [perspective:1600px]">
        <motion.div
          style={reduced ? undefined : { rotateX, scale, transformOrigin: "50% 100%" }}
          className="overflow-hidden rounded-[1.75rem] border border-border bg-surface shadow-[0_40px_120px_-40px_var(--glow)]"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
            <div role="tablist" aria-label="Example run stage" className="flex flex-wrap gap-1 rounded-full border border-border p-1">
              {STAGES.map((s) => (
                <button
                  key={s.id}
                  role="tab"
                  type="button"
                  aria-selected={stage.id === s.id}
                  onClick={() => setStage(s)}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-sm transition-colors",
                    stage.id === s.id ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-surface-2",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <span className="ml-auto rounded-full border border-border px-2.5 py-1 text-xs text-fg-muted">
              example states · not live data
            </span>
          </div>
          <div className="relative h-[460px]">
            <NetworkView
              variant="workspace"
              states={stage.states}
              flowing={stage.flowing}
              selectedId={selected}
              hoveredId={hovered}
              onSelect={setSelected}
              onHover={setHovered}
            />
            {selected && (
              <NodeInfoCard
                id={selected}
                state={stage.states[selected]}
                onClose={() => setSelected(null)}
                className="absolute right-4 top-4"
              />
            )}
          </div>
        </motion.div>
      </div>
    </Section>
  );
}
