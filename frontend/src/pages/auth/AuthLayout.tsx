import { MotionConfig, motion } from "framer-motion";
import type * as React from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/layout/Logo";
import { HeroLight } from "@/components/visual/HeroLight";
import { useReducedMotion } from "@/hooks/useReducedMotion";


/** Split layout: form on the left, the golden fibres on an always-dark panel on the right. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "user"}>
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <header>
          <Link to="/" aria-label="JudgeTrust home">
            <Logo />
          </Link>
        </header>
        <motion.main
          key={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10"
        >
          <h1 className="jt-display text-4xl">{title}</h1>
          <p className="mt-3 mb-10 text-[0.95rem] text-fg-muted">{subtitle}</p>
          {children}
        </motion.main>
        <footer className="text-xs text-fg-muted">Local workspace. Your account and data stay on this machine.</footer>
      </div>
      <aside aria-label="About JudgeTrust" className="dark relative isolate m-3 hidden overflow-hidden rounded-[1.75rem] bg-bg text-fg lg:block">
        <HeroLight className="-z-10" layout="panel" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-bg to-transparent" />
        <div className="pointer-events-none absolute inset-x-12 bottom-12">
          <p className="jt-display text-4xl">
            Evaluate the model.
            <br />
            <span className="text-fg-muted">Evaluate the evaluator.</span>
          </p>
          <p className="mt-4 text-sm text-fg-muted">Know which results you can trust.</p>
        </div>
      </aside>
    </div>
    </MotionConfig>
  );
}
