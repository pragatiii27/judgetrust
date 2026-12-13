import { useId } from "react";
import { cn } from "@/lib/utils";

/** Mark: a faceted diamond circled by two crossing orbits. */
export function LogoMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const face = `jt-face-${id}`;
  const ring = `jt-ring-${id}`;
  const edge = `jt-edge-${id}`;
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8 shrink-0", className)} aria-hidden="true">
      <defs>
        <linearGradient id={face} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F0C8FF" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FB923C" />
          <stop offset=".55" stopColor="#C084FC" />
          <stop offset="1" stopColor="#FB923C" />
        </linearGradient>
        <linearGradient id={edge} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#A78BFA" />
          <stop offset=".8" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#22D3EE" />
        </linearGradient>
      </defs>
      <path d="M12 27V22L32 5L52 22V27" fill="none" stroke="#B794F6" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M32 9L48 34H41L32 19L23 34H16Z" fill={`url(#${face})`} />
      <path d="M9 31L32 58L55 31" fill="none" stroke={`url(#${edge})`} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      <ellipse cx="32" cy="33" rx="28" ry="6.5" transform="rotate(-7 32 33)" fill="none" stroke={`url(#${ring})`} strokeWidth="1.9" />
      <ellipse cx="32" cy="35" rx="26" ry="7" transform="rotate(6 32 35)" fill="none" stroke={`url(#${ring})`} strokeWidth="1.4" strokeOpacity=".85" />
    </svg>
  );
}

export function Logo({
  className,
  showText = true,
  textClassName,
}: {
  className?: string;
  showText?: boolean;
  textClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      {showText && <span className={cn("text-[1.05rem] font-medium tracking-tight", textClassName)}>JudgeTrust</span>}
    </span>
  );
}
