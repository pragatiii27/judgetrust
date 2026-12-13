import { cn } from "@/lib/utils";

/** Mark: several strands meeting at one lit point inside a ring — many verdicts, one checked answer. */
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
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="none" stroke="var(--accent)" strokeOpacity="0.45" />
        <path
          d="M3 9C10 11 13 14 16 16M3 16h13M3 23c7-2 10-5 13-7"
          stroke="var(--accent)"
          strokeWidth="1.4"
          strokeLinecap="round"
          fill="none"
        />
        <circle cx="16" cy="16" r="3.4" fill="var(--accent)" />
        <path d="M19.5 16H29" stroke="var(--fg)" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {showText && <span className={cn("text-[1.05rem] font-medium tracking-tight", textClassName)}>JudgeTrust</span>}
    </span>
  );
}
