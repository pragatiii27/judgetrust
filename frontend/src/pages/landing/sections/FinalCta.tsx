import { motion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import { Link } from "react-router-dom";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/layout/Logo";
import { FibreField } from "@/components/visual/FibreField";
import { useMe } from "@/lib/queries";
import { PrimaryCta } from "./Hero";
import { SECTIONS } from "./LandingHeader";

// The light meets just under the headline, behind the button.
const CENTRE: [number, number] = [0.5, 0.8];

export function FinalCta({ pageLight = false }: { pageLight?: boolean }) {
  const { data: user } = useMe();
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  // The closing line grows into place as it scrolls up.
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "center center"] });
  const scale = useTransform(scrollYProgress, [0, 1], [0.82, 1]);
  const rotateX = useTransform(scrollYProgress, [0, 1], [28, 0]);
  return (
    <section
      ref={ref}
      aria-label="Get started"
      className={cn("dark relative isolate overflow-hidden px-6 py-32 text-fg sm:py-40", !pageLight && "bg-bg")}
    >
      {!pageLight && (
        <>
          <FibreField className="-z-10 opacity-60" focus={CENTRE} mobileFocus={CENTRE} density={0.6} />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(70%_70%_at_50%_70%,transparent,var(--bg)_90%)]" />
        </>
      )}
      <motion.div
        className="mx-auto max-w-3xl text-center [transform-perspective:900px]"
        style={reduced ? undefined : { scale, rotateX, transformPerspective: 900 }}
      >
        <h2 className="jt-display text-4xl sm:text-6xl">
          Don't just evaluate AI.
          <br />
          <span className="text-fg-muted">Know whether the evaluation holds up.</span>
        </h2>
        <div className="mt-12 flex justify-center">
          <PrimaryCta to={user ? "/app" : "/signup"}>{user ? "Open workspace" : "Create a local account"}</PrimaryCta>
        </div>
      </motion.div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-border px-6 pb-28 pt-12">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-8 text-sm text-fg-muted sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Logo className="text-fg" />
          <p className="mt-3 max-w-xs">Evaluate the model. Evaluate the evaluator. Know what you can trust.</p>
        </div>
        <nav className="grid grid-cols-2 gap-x-10 gap-y-2" aria-label="Footer">
          {SECTIONS.map(([label, id]) => (
            <a key={id} href={`#${id}`} className="hover:text-fg">
              {label}
            </a>
          ))}
          <Link to="/login" className="hover:text-fg">
            Log in
          </Link>
        </nav>
      </div>
    </footer>
  );
}
