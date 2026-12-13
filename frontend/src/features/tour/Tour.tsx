import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui";
import { TOUR_STEPS } from "./steps";

const DONE_KEY = "jt-tour-done";
const PAD = 8;

function markDone() {
  try {
    localStorage.setItem(DONE_KEY, "1");
  } catch {
    // Storage can be unavailable; the tour just shows again next time.
  }
}

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === "1";
  } catch {
    return true;
  }
}

/** The visible element for a step (desktop and mobile navs both carry the same data-tour name). */
function findTarget(name?: string): HTMLElement | null {
  if (!name) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/** Opens the walkthrough once, the first time someone reaches the workspace. */
export function useAutoTour() {
  const setOpen = useUiStore((s) => s.setTourOpen);
  useEffect(() => {
    if (import.meta.env.MODE === "test" || tourSeen()) return;
    const t = setTimeout(() => setOpen(true), 600);
    return () => clearTimeout(t);
  }, [setOpen]);
}

/** Step-by-step walkthrough: dims the page, cuts out the part being explained, and explains it. */
export function Tour() {
  const open = useUiStore((s) => s.tourOpen);
  const setOpen = useUiStore((s) => s.setTourOpen);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vw, setVw] = useState(() => window.innerWidth);
  const card = useRef<HTMLDivElement>(null);
  const step = TOUR_STEPS[i];
  const last = i === TOUR_STEPS.length - 1;

  const close = useCallback(() => {
    markDone();
    setOpen(false);
    setI(0);
  }, [setOpen]);

  // Track where the current target is, through resizes and scrolling.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      setVw(window.innerWidth);
      const el = findTarget(step.target);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, step.target]);

  useEffect(() => {
    if (open) card.current?.focus();
  }, [open, i]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") (last ? close() : setI((n) => n + 1));
      if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, last, close]);

  if (!open) return null;

  const hole = rect && {
    x: rect.left - PAD,
    y: rect.top - PAD,
    w: rect.width + PAD * 2,
    h: rect.height + PAD * 2,
  };
  const cardW = Math.min(380, vw - 24);
  // Under the target when there's room, else above; centred when there's no target.
  const style: React.CSSProperties = hole
    ? {
        width: cardW,
        left: Math.min(Math.max(12, hole.x + hole.w / 2 - cardW / 2), vw - cardW - 12),
        ...(hole.y + hole.h + 300 < window.innerHeight
          ? { top: hole.y + hole.h + 14 }
          : { bottom: window.innerHeight - hole.y + 14 }),
      }
    : { width: cardW, left: "50%", top: "50%", transform: "translate(-50%, -50%)" };

  return createPortal(
    <div className="fixed inset-0 z-[100]">
      {/* Dimmed page with a cut-out around the part being explained. Clicking it doesn't close the tour. */}
      <svg className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <mask id="jt-tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {hole && <rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={18} fill="black" />}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(4,4,10,0.66)" mask="url(#jt-tour-mask)" />
        {hole && (
          <rect
            x={hole.x}
            y={hole.y}
            width={hole.w}
            height={hole.h}
            rx={18}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            className="drop-shadow-[0_0_12px_var(--accent)]"
          />
        )}
      </svg>
      <AnimatePresence mode="wait">
        <motion.div
          key={i}
          ref={card}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-title"
          aria-describedby="tour-body"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2 }}
          className="absolute rounded-2xl border border-border bg-surface p-5 text-fg shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] outline-none"
          style={style}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="tabular text-xs text-fg-muted">
              {i + 1} of {TOUR_STEPS.length}
            </p>
            <button
              type="button"
              onClick={close}
              aria-label="Close the walkthrough"
              className="-m-1 rounded-full p-1 text-fg-muted hover:bg-surface-2 hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>
          <h2 id="tour-title" className="jt-display mt-1 text-2xl">
            {step.title}
          </h2>
          <div id="tour-body" className="mt-3 space-y-2.5 text-[0.92rem] leading-relaxed text-fg-muted">
            {step.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <div className="mt-5 flex items-center gap-2">
            <div className="flex gap-1" aria-hidden="true">
              {TOUR_STEPS.map((_, n) => (
                <span key={n} className={cn("h-1.5 rounded-full transition-all", n === i ? "w-5 bg-accent" : "w-1.5 bg-border")} />
              ))}
            </div>
            <div className="ml-auto flex gap-2">
              {i === 0 ? (
                <Button variant="ghost" size="sm" onClick={close}>
                  Skip
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setI(i - 1)}>
                  <ArrowLeft /> Back
                </Button>
              )}
              <Button size="sm" onClick={() => (last ? close() : setI(i + 1))}>
                {i === 0 ? "Show me around" : last ? "Finish" : "Next"} {!last && <ArrowRight />}
              </Button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body,
  );
}
