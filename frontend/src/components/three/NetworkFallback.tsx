import { useThemeColors } from "@/hooks/useThemeColors";
import { cn } from "@/lib/utils";
import {
  NETWORK_EDGES,
  NETWORK_NODES,
  NODE_BY_ID,
  type NodeId,
  type NodeStates,
  STATUS_LABEL,
  STATUS_TONE,
  isConnected,
} from "./networkModel";
import { toneColor } from "./tone";

export interface NetworkViewProps {
  states?: NodeStates;
  selectedId?: NodeId | null;
  hoveredId?: NodeId | null;
  onSelect?: (id: NodeId | null) => void;
  onHover?: (id: NodeId | null) => void;
  /** Animate particles along edges. Only pass true when something is really flowing,
   *  except on marketing pages where the flow illustrates the concept. */
  flowing?: boolean;
  showLabels?: boolean;
  className?: string;
}

const W = 640;
const H = 420;
const project = ([x, y]: [number, number, number]) => ({ x: ((x + 3.8) / 6.6) * W, y: ((2.5 - y) / 4.9) * H });

/** 2D version of the network: used when WebGL is unavailable, 3D is turned off,
 *  or while the 3D scene loads. Same data, same interactions. */
export function NetworkFallback({
  states,
  selectedId = null,
  hoveredId = null,
  onSelect,
  onHover,
  flowing = false,
  showLabels = true,
  className,
}: NetworkViewProps) {
  const c = useThemeColors();
  const focus = hoveredId ?? selectedId;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cn("h-full w-full", className)}
      role="group"
      aria-label="JudgeTrust system network"
      data-testid="network-fallback"
    >
      {NETWORK_EDGES.map(([a, b]) => {
        const p = project(NODE_BY_ID[a].position);
        const q = project(NODE_BY_ID[b].position);
        const lit = focus && (focus === a || focus === b);
        return (
          <line
            key={`${a}-${b}`}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            stroke={c.cyan}
            strokeOpacity={lit ? 0.9 : 0.3}
            strokeWidth={lit ? 2 : 1.2}
            strokeDasharray={flowing ? "4 8" : undefined}
            className={flowing ? "jt-flow" : undefined}
          />
        );
      })}
      {NETWORK_NODES.map((n) => {
        const p = project(n.position);
        const state = states?.[n.id];
        const color = state ? toneColor(STATUS_TONE[state.status], c) : c.accent;
        const dim = focus && focus !== n.id && !isConnected(n.id, focus);
        const label = `${n.label}${state ? `: ${STATUS_LABEL[state.status]}` : ""}`;
        return (
          <g
            key={n.id}
            role="button"
            tabIndex={0}
            aria-label={label}
            aria-pressed={selectedId === n.id}
            opacity={dim ? 0.4 : 1}
            className="cursor-pointer outline-none"
            onMouseEnter={() => onHover?.(n.id)}
            onMouseLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(n.id)}
            onBlur={() => onHover?.(null)}
            onClick={() => onSelect?.(selectedId === n.id ? null : n.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect?.(selectedId === n.id ? null : n.id);
              }
            }}
          >
            <circle cx={p.x} cy={p.y} r={30} fill={color} opacity={focus === n.id ? 0.25 : 0.12} />
            <circle cx={p.x} cy={p.y} r={selectedId === n.id ? 10 : 8} fill={color} />
            {showLabels && (
              <text x={p.x} y={p.y + 28} textAnchor="middle" fontSize="13" fill={c.fgMuted}>
                {n.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
