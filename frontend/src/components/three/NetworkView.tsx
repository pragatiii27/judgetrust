import { Component, type ReactNode, Suspense, lazy, useRef, useState } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useVisibility } from "@/hooks/useVisibility";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/theme";
import type { NetworkVariant } from "./NetworkCanvas";
import { NetworkFallback, type NetworkViewProps } from "./NetworkFallback";
import { NETWORK_NODES, STATUS_LABEL } from "./networkModel";
import { hasWebGL } from "./webgl";

const NetworkCanvas = lazy(() => import("./NetworkCanvas"));

class CanvasErrorBoundary extends Component<{ fallback: ReactNode; onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn("3D view failed, using 2D fallback:", err);
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Network visualisation with automatic fallback to 2D when WebGL is missing,
 *  3D is turned off in Settings, the scene crashes, or the GPU context is lost.
 *  Rendering pauses when off-screen or when the tab is hidden. */
export function NetworkView({
  variant,
  className,
  ...props
}: NetworkViewProps & { variant: NetworkVariant }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useVisibility(ref);
  const quality = useThemeStore((s) => s.render3d);
  const reducedMotion = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const use3d = quality !== "off" && !failed && hasWebGL();
  const fallback = <NetworkFallback {...props} flowing={!!props.flowing && !reducedMotion} />;

  return (
    <div ref={ref} className={cn("relative h-full w-full", className)}>
      {use3d ? (
        <CanvasErrorBoundary fallback={fallback} onError={() => setFailed(true)}>
          <Suspense fallback={<NetworkFallback {...props} flowing={false} />}>
            <NetworkCanvas
              {...props}
              variant={variant}
              paused={!visible}
              reducedMotion={reducedMotion}
              quality={quality}
              onContextLost={() => setFailed(true)}
            />
          </Suspense>
        </CanvasErrorBoundary>
      ) : (
        fallback
      )}
      {use3d && (
        // The canvas isn't keyboard-reachable, so mirror the nodes as hidden buttons.
        <ul className="sr-only">
          {NETWORK_NODES.map((n) => {
            const s = props.states?.[n.id];
            return (
              <li key={n.id}>
                <button
                  type="button"
                  aria-pressed={props.selectedId === n.id}
                  onFocus={() => props.onHover?.(n.id)}
                  onBlur={() => props.onHover?.(null)}
                  onClick={() => props.onSelect?.(props.selectedId === n.id ? null : n.id)}
                >
                  {n.label}
                  {s ? `: ${STATUS_LABEL[s.status]}` : ""}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
