import { X } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { NODE_BY_ID, type NodeId, type NodeState, STATUS_LABEL, STATUS_TONE } from "./networkModel";

const BADGE_TONE = { success: "success", warning: "warning", error: "error", cyan: "accent", accent: "accent", neutral: "neutral" } as const;

/** Explanation panel for a selected network node. */
export function NodeInfoCard({
  id,
  state,
  onClose,
  className,
}: {
  id: NodeId;
  state?: NodeState;
  onClose: () => void;
  className?: string;
}) {
  const node = NODE_BY_ID[id];
  return (
    <div
      role="dialog"
      aria-label={`${node.label} details`}
      className={cn("z-10 w-72 rounded-lg border border-border bg-surface/95 p-4 shadow-lg backdrop-blur", className)}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold">{node.label}</h3>
        <button type="button" onClick={onClose} className="rounded p-0.5 text-fg-muted hover:bg-surface-2" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      {state && (
        <div className="mt-2 space-y-1">
          <Badge tone={BADGE_TONE[STATUS_TONE[state.status]]}>{STATUS_LABEL[state.status]}</Badge>
          <p className="text-sm">{state.detail}</p>
        </div>
      )}
      <p className="mt-2 text-sm text-fg-muted">{node.role}</p>
      {state?.href && (
        <Link to={state.href} className="mt-3 inline-block text-sm font-medium text-accent-text hover:underline">
          {state.hrefLabel ?? "Open"} →
        </Link>
      )}
    </div>
  );
}
