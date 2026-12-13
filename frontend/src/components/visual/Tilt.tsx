import type * as React from "react";
import { useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";

/**
 * Leans its content towards the pointer in 3D, with a soft light where the pointer is.
 * Mouse and pen only; touch and reduced motion get a plain box. Works on any element:
 * pass the rounding in className so the light is clipped to the same shape.
 */
export function Tilt({
  children,
  className,
  max = 7,
  as: Tag = "div",
}: {
  children: React.ReactNode;
  className?: string;
  /** Largest lean in degrees. */
  max?: number;
  as?: "div" | "li";
}) {
  const ref = useRef<HTMLElement>(null);
  const glare = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();

  const onMove = (e: React.PointerEvent) => {
    if (reduced || e.pointerType === "touch" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    ref.current.style.transform = `perspective(1000px) rotateX(${(0.5 - y) * max}deg) rotateY(${(x - 0.5) * max}deg) translateZ(0)`;
    if (glare.current) {
      glare.current.style.opacity = "1";
      glare.current.style.background = `radial-gradient(420px circle at ${x * 100}% ${y * 100}%, color-mix(in oklab, var(--accent) 16%, transparent), transparent 60%)`;
    }
  };
  const onLeave = () => {
    if (ref.current) ref.current.style.transform = "";
    if (glare.current) glare.current.style.opacity = "0";
  };

  return (
    <Tag
      ref={ref as React.Ref<HTMLDivElement & HTMLLIElement>}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={cn("relative transition-transform duration-200 ease-out will-change-transform", className)}
    >
      {children}
      <span
        ref={glare}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300"
      />
    </Tag>
  );
}
