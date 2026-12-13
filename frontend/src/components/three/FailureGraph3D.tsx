import { Line, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import { useThemeColors } from "@/hooks/useThemeColors";
import type { GraphNode } from "@/lib/adaptive";
import type { Render3D } from "@/stores/theme";

export interface FailureGraph3DProps {
  nodes: GraphNode[];
  edges: { from: string; to: string }[];
  hoverId: string | null;
  onHover: (id: string | null) => void;
  quality: Exclude<Render3D, "off">;
  onContextLost: () => void;
}

const ROUND_GAP = 1.3;

export function ringRadius(nodes: GraphNode[]): number {
  return Math.max(1.6, new Set(nodes.map((n) => n.seed_idx ?? 0)).size * 0.28);
}

/** Layout: one ring per round, top to bottom. Each seed item gets its own angle, so a case and the
 *  mutations derived from it line up in a column and a lineage reads as a vertical thread. */
export function layout3d(nodes: GraphNode[]): Map<string, [number, number, number]> {
  const seeds = Array.from(new Set(nodes.map((n) => n.seed_idx ?? 0))).sort((a, b) => a - b);
  const rounds = Math.max(1, ...nodes.map((n) => n.round + 1));
  const radius = ringRadius(nodes);
  const pos = new Map<string, [number, number, number]>();
  const perSlot = new Map<string, number>();
  for (const n of [...nodes].sort((a, b) => a.idx - b.idx)) {
    const s = seeds.indexOf(n.seed_idx ?? 0);
    const key = `${n.round}:${s}`;
    const k = perSlot.get(key) ?? 0;
    perSlot.set(key, k + 1);
    // Several cases from the same seed in one round sit side by side on the ring.
    const angle = (s / seeds.length) * Math.PI * 2 + k * 0.12;
    const y = ((rounds - 1) / 2 - n.round) * ROUND_GAP;
    pos.set(n.id, [Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
  }
  return pos;
}

/** The 3D failure graph. Loaded lazily; the 2D view and the keyboard list stay available. */
export default function FailureGraph3D({ nodes, edges, hoverId, onHover, quality, onContextLost }: FailureGraph3DProps) {
  const c = useThemeColors();
  const pos = useMemo(() => layout3d(nodes), [nodes]);
  const rounds = Math.max(1, ...nodes.map((n) => n.round + 1));
  const radius = ringRadius(nodes);
  // A faint circle per round gives the eye a floor to judge depth by.
  const rings = useMemo(
    () =>
      Array.from({ length: rounds }, (_, r) => {
        const y = ((rounds - 1) / 2 - r) * ROUND_GAP;
        return Array.from({ length: 65 }, (_, i) => {
          const a = (i / 64) * Math.PI * 2;
          return [Math.cos(a) * radius, y, Math.sin(a) * radius] as [number, number, number];
        });
      }),
    [rounds, radius],
  );
  const color = (v: string | null) => (v === "fail" ? c.error : v === "pass" ? c.success : c.fgMuted);

  return (
    <Canvas
      // Renders only when something changes (dragging, hovering): no cost while you read the page.
      frameloop="demand"
      dpr={quality === "high" ? [1, 1.75] : 1}
      gl={{ antialias: quality === "high", alpha: true, powerPreference: "low-power" }}
      camera={{ position: [0, 1.5, 6 + rounds * 0.6], fov: 45 }}
      onPointerMissed={() => onHover(null)}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          onContextLost();
        });
      }}
      aria-hidden="true"
    >
      <ambientLight intensity={0.8} />
      <directionalLight position={[4, 6, 5]} intensity={0.9} />
      {rings.map((pts, r) => (
        <Line key={`ring-${r}`} points={pts} color={c.border} lineWidth={1} transparent opacity={0.45} />
      ))}
      {edges.map((e) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        return a && b ? <Line key={`${e.from}-${e.to}`} points={[a, b]} color={c.border} lineWidth={1.5} /> : null;
      })}
      {nodes.map((n) => {
        const p = pos.get(n.id)!;
        const on = hoverId === n.id;
        const ring = n.human === "confirmed" ? c.fg : n.human === "rejected" ? c.warning : null;
        return (
          <group key={n.id} position={p}>
            <mesh
              scale={on ? 1.45 : 1}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHover(n.id);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onHover(n.id);
              }}
            >
              <sphereGeometry args={[0.13, quality === "high" ? 24 : 12, quality === "high" ? 16 : 8]} />
              <meshStandardMaterial color={color(n.verdict)} emissive={color(n.verdict)} emissiveIntensity={on ? 0.6 : 0.2} />
            </mesh>
            {ring && (
              <mesh scale={on ? 1.45 : 1}>
                <torusGeometry args={[0.2, 0.025, 8, 32]} />
                <meshBasicMaterial color={ring} />
              </mesh>
            )}
          </group>
        );
      })}
      <OrbitControls enablePan={false} minDistance={3} maxDistance={25} makeDefault />
    </Canvas>
  );
}
