import { Component, type ReactNode, Suspense, lazy, useRef, useState } from "react";
import { hasWebGL } from "@/components/three/webgl";
import type { FibreLayout } from "@/components/three/FibreScene3D";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useVisibility } from "@/hooks/useVisibility";
import { getPalette } from "@/lib/palettes";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/theme";
import { FibreField } from "./FibreField";

const FibreScene3D = lazy(() => import("@/components/three/FibreScene3D"));

class Boundary extends Component<{ fallback: ReactNode; onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn("3D hero failed, using 2D:", err);
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Whether the 3D light will run here, and whether the pointer is touch. */
export function useLight3D() {
  const quality = useThemeStore((s) => s.render3d);
  const reduced = useReducedMotion();
  const coarse = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  return { use3d: quality !== "off" && !reduced && hasWebGL(), coarse };
}

const PANEL_FOCUS: [number, number] = [0.58, 0.42];

/** The fibre light: interactive three.js when it can run, otherwise the 2D canvas.
 *  2D is used when WebGL is missing, 3D is off in Settings, motion is reduced, or the scene fails. */
export function HeroLight({ layout = "hero", className }: { layout?: FibreLayout; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useVisibility(ref, "0px");
  const quality = useThemeStore((s) => s.render3d);
  const palette = getPalette(useThemeStore((s) => s.palette));
  const [failed, setFailed] = useState(false);
  const { use3d: can3d, coarse } = useLight3D();
  const use3d = can3d && !failed;
  const fallback =
    layout === "panel" ? <FibreField focus={PANEL_FOCUS} density={0.75} /> : <FibreField />;

  return (
    <div ref={ref} className={cn("absolute inset-0", className)} data-testid="hero-light" data-mode={use3d ? "3d" : "2d"}>
      {use3d ? (
        <Boundary fallback={fallback} onError={() => setFailed(true)}>
          <Suspense fallback={fallback}>
            <FibreScene3D
              palette={palette}
              quality={quality === "low" ? "low" : "high"}
              paused={!visible}
              layout={layout}
              allowDrag={!coarse}
              onContextLost={() => setFailed(true)}
            />
          </Suspense>
        </Boundary>
      ) : (
        fallback
      )}
    </div>
  );
}
