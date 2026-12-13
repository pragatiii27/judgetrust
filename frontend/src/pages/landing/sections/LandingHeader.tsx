import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/layout/Logo";
import { ThemeMenu } from "@/components/layout/ThemeMenu";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const SECTIONS = [
  ["Problem", "problem"],
  ["How it works", "how"],
  ["Capabilities", "capabilities"],
  ["Reliability Lab", "reliability"],
  ["Workflow", "workflow"],
  ["Preview", "preview"],
  ["Local-first", "local"],
] as const;

/** Top bar over the (always dark) hero. */
export function LandingHeader() {
  const { data: user } = useMe();
  return (
    <header className="dark absolute inset-x-0 top-0 z-40 text-fg">
      <div className="mx-auto flex h-20 max-w-[1240px] items-center gap-6 px-6">
        <Link to="/" aria-label="JudgeTrust home">
          <Logo />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <ThemeMenu />
          {user ? (
            <Link to="/app" className="rounded-full bg-fg px-5 py-2.5 text-sm font-medium text-bg">
              Open workspace
            </Link>
          ) : (
            <>
              <Link to="/login" className="hidden rounded-full px-4 py-2.5 text-sm text-fg-muted hover:text-fg sm:block">
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-full border border-fg/20 bg-fg/5 px-5 py-2.5 text-sm font-medium backdrop-blur hover:border-fg/45"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/** Floating pill at the bottom of the screen: where you are on the page, and a way to jump. */
export function SectionDock() {
  const [shown, setShown] = useState(false);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 0.7);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    // The active section is whichever one crosses the middle of the screen.
    const onScroll = () => {
      const mid = window.innerHeight / 2;
      let current: string | null = null;
      for (const [, id] of SECTIONS) {
        const r = document.getElementById(id)?.getBoundingClientRect();
        if (r && r.top <= mid && r.bottom > mid) current = id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <AnimatePresence>
      {shown && (
        <motion.nav
          aria-label="Page sections"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.3 }}
          className="jt-glass fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 gap-0.5 overflow-x-auto rounded-full p-1.5 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.55)]"
        >
          {SECTIONS.map(([label, id]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={active === id ? "location" : undefined}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-2 text-sm transition-colors",
                active === id ? "bg-accent font-medium text-accent-fg" : "text-fg-muted hover:text-fg",
              )}
            >
              {label}
            </a>
          ))}
        </motion.nav>
      )}
    </AnimatePresence>
  );
}
