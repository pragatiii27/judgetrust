import { motion, useScroll, useTransform } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { HeroLight, useLight3D } from "@/components/visual/HeroLight";
import { Magnetic } from "@/components/visual/Magnetic";
import { useEffect, useRef } from "react";
import { useMe } from "@/lib/queries";

const FACTS = ["Runs on Ollama, on your CPU", "No paid APIs", "Human labels stay independent"];

/** Light pill with a gold disc holding the arrow. Used for the main call to action. */
export function PrimaryCta({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="group inline-flex h-13 items-center gap-4 rounded-full bg-fg py-1.5 pl-6 pr-1.5 text-[0.95rem] font-medium text-bg transition-shadow hover:shadow-[0_0_40px_-6px_var(--accent)]"
    >
      {children}
      <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-fg transition-transform group-hover:translate-x-0.5">
        <ArrowRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  );
}

/** `pageLight`: the 3D light is drawn behind the whole page, so the hero stays see-through. */
export function Hero({ pageLight = false }: { pageLight?: boolean }) {
  const { data: user } = useMe();
  const { use3d, coarse } = useLight3D();
  const reduced = useReducedMotion();
  // As you scroll away, the two headline lines slide apart and the copy fades.
  const { scrollY } = useScroll();
  const left = useTransform(scrollY, [0, 650], [0, -160]);
  const right = useTransform(scrollY, [0, 650], [0, 160]);
  const fade = useTransform(scrollY, [0, 550], [1, 0.1]);
  const rise = useTransform(scrollY, [0, 650], [0, -60]);
  // A soft light that follows the pointer across the hero.
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduced) return;
    const move = (e: PointerEvent) => {
      if (!spot.current || e.pointerType !== "mouse") return;
      spot.current.style.background = `radial-gradient(520px circle at ${e.clientX}px ${e.clientY + window.scrollY}px, color-mix(in oklab, var(--accent) 14%, transparent), transparent 65%)`;
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [reduced]);
  return (
    // The hero is always dark: the fibres only read as light on black.
    <section
      className={cn(
        "dark relative isolate min-h-[100svh] overflow-hidden text-fg",
        pageLight ? "pointer-events-none [&_a]:pointer-events-auto" : "bg-bg",
      )}
    >
      {!pageLight && <HeroLight className="-z-10" />}
      <div ref={spot} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-3/5 bg-gradient-to-r from-bg/80 to-transparent" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-gradient-to-t from-bg via-bg/70 to-transparent"
      />
      <div className="pointer-events-none mx-auto flex min-h-[100svh] max-w-[1240px] flex-col justify-end px-6 pb-24 pt-36 sm:pb-28 [&_a]:pointer-events-auto">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 1.1, delay: 0.2, ease: "easeOut" }}
        >
          <p className="jt-marker">Local LLM evaluation, with the judge checked too</p>
          <h1 className="jt-display mt-6 text-[clamp(3.1rem,8.4vw,7.6rem)]">
            <motion.span className="inline-block" style={reduced ? undefined : { x: left, opacity: fade }}>
              Evaluate AI.
            </motion.span>
            <br />
            <motion.span className="inline-block text-fg-muted" style={reduced ? undefined : { x: right, opacity: fade }}>
              Evaluate the Evaluator.
            </motion.span>
          </h1>
          <motion.div
            style={reduced ? undefined : { y: rise, opacity: fade }}
            className="mt-10 flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between"
          >
            <div>
              <p className="max-w-md text-[1.05rem] leading-relaxed text-fg-muted">
                Grade your models with an LLM judge, then label a sample yourself, blind, and see how far that
                judge can be trusted. With sample sizes and intervals, never a bare score.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Magnetic>
                  <PrimaryCta to={user ? "/app" : "/signup"}>{user ? "Open workspace" : "Get started"}</PrimaryCta>
                </Magnetic>
                <Magnetic>
                <a
                  href="#how"
                  className="inline-flex h-13 items-center rounded-full border border-fg/20 px-6 text-[0.95rem] text-fg transition-colors hover:border-fg/50"
                >
                  Explore Platform
                </a>
                </Magnetic>
              </div>
            </div>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-muted lg:max-w-xs lg:flex-col lg:border-l lg:border-border lg:pl-6">
              {FACTS.map((f) => (
                <li key={f}>{f}</li>
              ))}
              {use3d && (
                <li aria-hidden="true" className="text-accent-text">
                  {coarse ? "Tap the light." : "Drag to turn it. Click the light."}
                </li>
              )}
            </ul>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
