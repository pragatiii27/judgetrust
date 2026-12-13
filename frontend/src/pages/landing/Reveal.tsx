import { useReducedMotion } from "@/hooks/useReducedMotion";
import { motion } from "framer-motion";
import type * as React from "react";
import { cn } from "@/lib/utils";

/** A quiet fade as content enters the view. Framer honours reduced motion via MotionConfig. */
export function Reveal({
  children,
  delay = 0,
  className,
  as = "div",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  /** Use "li" inside lists so the list structure stays valid for screen readers. */
  as?: "div" | "li";
}) {
  const Tag = as === "li" ? motion.li : motion.div;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0 }}
      whileInView={{ opacity: 1 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.7, delay, ease: "easeOut" }}
    >
      {children}
    </Tag>
  );
}

/** Headline whose words flip up into place in 3D, one after another, as it scrolls into view. */
export function FlipWords({ text, className }: { text: string; className?: string }) {
  const reduced = useReducedMotion();
  if (reduced) return <span className={className}>{text}</span>;
  const words = text.split(" ");
  return (
    <span className={cn("inline [perspective:900px]", className)}>
      {words.map((w, i) => (
        <span key={i}>
          <motion.span
            className="inline-block origin-bottom"
            initial={{ opacity: 0, rotateX: -85, y: 18 }}
            whileInView={{ opacity: 1, rotateX: 0, y: 0 }}
            viewport={{ once: true, margin: "-40px" }}
            transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
          >
            {w}
          </motion.span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </span>
  );
}

/** Left-aligned section opener: a short marker, a large light headline, one paragraph. */
export function SectionHeading({
  eyebrow,
  title,
  children,
  className,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("max-w-3xl", className)}>
      <p className="jt-marker">{eyebrow}</p>
      <h2 className="jt-display mt-5 text-4xl sm:text-5xl lg:text-[3.6rem]">
        <FlipWords text={title} />
      </h2>
      {children && <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-fg-muted">{children}</p>}
    </div>
  );
}

/** Shared section frame so spacing stays the same everywhere. */
export function Section({
  id,
  className,
  children,
  label,
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <section id={id} aria-label={label} className={cn("scroll-mt-6 px-6 py-28 sm:py-36", className)}>
      <div className="mx-auto max-w-[1240px]">{children}</div>
    </section>
  );
}
