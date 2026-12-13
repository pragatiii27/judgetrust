import { Line } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { type MutableRefObject, useMemo, useRef } from "react";
import * as THREE from "three";
import { useThemeColors } from "@/hooks/useThemeColors";
import type { Render3D } from "@/stores/theme";
import type { NetworkViewProps } from "./NetworkFallback";
import {
  NETWORK_EDGES,
  NETWORK_NODES,
  NODE_BY_ID,
  type NetworkNodeDef,
  type NodeId,
  STATUS_LABEL,
  STATUS_TONE,
  isConnected,
} from "./networkModel";
import { toneColor } from "./tone";

export type NetworkVariant = "hero" | "ambient" | "workspace";

export interface NetworkCanvasProps extends NetworkViewProps {
  variant: NetworkVariant;
  paused: boolean;
  reducedMotion: boolean;
  quality: Exclude<Render3D, "off">;
  onContextLost: () => void;
}

// Node positions span x -3.0…1.9 and y -1.6…1.9; shift so the graph is centred on the origin.
const CENTER_OFFSET: [number, number, number] = [0.55, -0.15, 0];
const PARALLAX: Record<NetworkVariant, number> = { hero: 0.7, ambient: 0.35, workspace: 0 };
const CAMERA_Z: Record<NetworkVariant, number> = { hero: 8.4, ambient: 8.6, workspace: 7.4 };

/** The 3D network scene. Loaded lazily; never imported directly by pages. */
export default function NetworkCanvas(props: NetworkCanvasProps) {
  const { variant, paused, reducedMotion, quality, flowing, onSelect, onContextLost } = props;
  const animating = !reducedMotion && (flowing || variant !== "workspace");
  // "demand" renders only when something changes, so an idle dashboard costs nothing.
  const frameloop = paused ? "never" : animating ? "always" : "demand";

  const labelRefs = useRef<Partial<Record<NodeId, HTMLDivElement | null>>>({});
  const c = useThemeColors();
  const focus = props.hoveredId ?? props.selectedId ?? null;

  return (
    <div className="absolute inset-0">
    <Canvas
      frameloop={frameloop}
      dpr={quality === "high" ? [1, 1.75] : 1}
      gl={{ antialias: quality === "high", alpha: true, powerPreference: "low-power" }}
      camera={{ position: [0, 0, CAMERA_Z[variant]], fov: 45 }}
      onPointerMissed={() => onSelect?.(null)}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          onContextLost();
        });
      }}
      aria-hidden="true"
      data-testid="network-canvas"
    >
      <Scene {...props} animating={animating} labelRefs={labelRefs} />
    </Canvas>
    {(props.showLabels ?? true) && (
      // Labels are plain DOM positioned from the 3D scene each frame: crisp text,
      // no extra React roots, and they stay below overlays such as the info card.
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {NETWORK_NODES.map((n) => {
          const state = props.states?.[n.id];
          const dim = !!focus && focus !== n.id && !isConnected(n.id, focus);
          const color = state ? toneColor(STATUS_TONE[state.status], c) : c.accent;
          return (
            <div
              key={n.id}
              ref={(el) => {
                labelRefs.current[n.id] = el;
              }}
              className="absolute left-0 top-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium shadow-sm transition-opacity"
              style={{
                transform: "translate(-9999px, 0)",
                background: c.surface,
                borderColor: c.border,
                color: c.fg,
                opacity: dim ? 0.35 : 1,
              }}
            >
              {n.label}
              {state && (
                <span className="ml-1.5 inline-flex items-center gap-1" style={{ color: c.fgMuted }}>
                  <span className="inline-block size-1.5 rounded-full" style={{ background: color }} />
                  {STATUS_LABEL[state.status]}
                </span>
              )}
            </div>
          );
        })}
      </div>
    )}
    </div>
  );
}

type LabelRefs = MutableRefObject<Partial<Record<NodeId, HTMLDivElement | null>>>;

function Scene(props: NetworkCanvasProps & { animating: boolean; labelRefs: LabelRefs }) {
  const { variant, reducedMotion, quality, animating, states, flowing } = props;
  const c = useThemeColors();
  const group = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const focus = props.hoveredId ?? props.selectedId ?? null;

  useFrame(({ clock }) => {
    if (!group.current || !animating || variant === "workspace") return;
    // Slow, small sway so the hero feels alive without spinning.
    group.current.rotation.y = Math.sin(clock.elapsedTime * 0.15) * 0.28;
    group.current.rotation.x = Math.sin(clock.elapsedTime * 0.11) * 0.06;
  });

  return (
    <>
      <ambientLight intensity={c.isDark ? 0.55 : 0.9} />
      <pointLight position={[4, 5, 6]} intensity={c.isDark ? 40 : 25} />
      <CameraRig variant={variant} reducedMotion={reducedMotion} selectedId={props.selectedId ?? null} />
      <group ref={group}>
        <group ref={inner} position={CENTER_OFFSET}>
        {NETWORK_EDGES.map(([a, b]) => {
          const lit = !!focus && (focus === a || focus === b);
          const dim = !!focus && !lit;
          return (
            <Line
              key={`${a}-${b}`}
              points={[NODE_BY_ID[a].position, NODE_BY_ID[b].position]}
              color={c.cyan}
              lineWidth={lit ? 2.2 : 1.1}
              transparent
              opacity={lit ? 0.95 : dim ? 0.12 : 0.38}
            />
          );
        })}
        {NETWORK_NODES.map((n) => {
          const state = states?.[n.id];
          return (
            <NodeMesh
              key={n.id}
              def={n}
              color={state ? toneColor(STATUS_TONE[state.status], c) : c.accent}
              selected={props.selectedId === n.id}
              hovered={props.hoveredId === n.id}
              dim={!!focus && focus !== n.id && !isConnected(n.id, focus)}
              onHover={props.onHover}
              onSelect={(id) => props.onSelect?.(props.selectedId === id ? null : id)}
            />
          );
        })}
        {flowing && !reducedMotion && <FlowParticles color={c.cyan} perEdge={quality === "high" ? 3 : 1} />}
        </group>
      </group>
      <LabelProjector inner={inner} labelRefs={props.labelRefs} />
    </>
  );
}

function NodeMesh({
  def,
  color,
  selected,
  hovered,
  dim,
  onHover,
  onSelect,
}: {
  def: NetworkNodeDef;
  color: string;
  selected: boolean;
  hovered: boolean;
  dim: boolean;
  onHover?: (id: NodeId | null) => void;
  onSelect: (id: NodeId) => void;
}) {
  const scale = selected ? 1.35 : hovered ? 1.18 : 1;
  return (
    <group position={def.position}>
      <mesh
        scale={scale}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "pointer";
          onHover?.(def.id);
        }}
        onPointerOut={() => {
          document.body.style.cursor = "";
          onHover?.(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(def.id);
        }}
      >
        <sphereGeometry args={[0.2, 24, 24]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={hovered || selected ? 1.1 : 0.55}
          transparent
          opacity={dim ? 0.35 : 1}
        />
      </mesh>
      <mesh scale={scale}>
        <sphereGeometry args={[0.5, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={dim ? 0.03 : hovered || selected ? 0.22 : 0.1} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Small points that travel along each edge, from source to destination. */
function FlowParticles({ color, perEdge }: { color: string; perEdge: number }) {
  const count = NETWORK_EDGES.length * perEdge;
  const positions = useMemo(() => new Float32Array(count * 3), [count]);
  const geom = useRef<THREE.BufferGeometry>(null);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    let i = 0;
    NETWORK_EDGES.forEach(([from, to], e) => {
      a.fromArray(NODE_BY_ID[from].position);
      b.fromArray(NODE_BY_ID[to].position);
      for (let k = 0; k < perEdge; k++) {
        const f = (t * 0.28 + k / perEdge + e * 0.137) % 1;
        positions[i++] = a.x + (b.x - a.x) * f;
        positions[i++] = a.y + (b.y - a.y) * f;
        positions[i++] = a.z + (b.z - a.z) * f;
      }
    });
    const attr = geom.current?.getAttribute("position");
    if (attr) attr.needsUpdate = true;
  });

  return (
    <points>
      <bufferGeometry ref={geom}>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color={color} size={0.09} sizeAttenuation transparent opacity={0.9} depthWrite={false} />
    </points>
  );
}

/** Pointer parallax (marketing variants) and focus-on-selection (workspace).
 *  In "demand" mode it keeps requesting frames only until the camera settles. */
function CameraRig({
  variant,
  reducedMotion,
  selectedId,
}: {
  variant: NetworkVariant;
  reducedMotion: boolean;
  selectedId: NodeId | null;
}) {
  const { camera, pointer, invalidate } = useThree();
  const target = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const lookTarget = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, dt) => {
    const amp = reducedMotion ? 0 : PARALLAX[variant];
    const focus = variant === "workspace" && selectedId ? NODE_BY_ID[selectedId].position : null;
    target.set(pointer.x * amp, pointer.y * amp * 0.6, CAMERA_Z[variant]);
    lookTarget.set(0, 0, 0);
    if (focus) {
      const fx = focus[0] + CENTER_OFFSET[0];
      const fy = focus[1] + CENTER_OFFSET[1];
      target.set(fx * 0.3, fy * 0.3, CAMERA_Z[variant] - 0.6);
      lookTarget.set(fx * 0.35, fy * 0.35, 0);
    }
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 4);
    camera.position.lerp(target, k);
    look.lerp(lookTarget, k);
    camera.lookAt(look);
    if (camera.position.distanceTo(target) > 0.002 || look.distanceTo(lookTarget) > 0.002) invalidate();
  });
  return null;
}

/** Projects each node's world position to screen space and moves its DOM label there. */
function LabelProjector({ inner, labelRefs }: { inner: MutableRefObject<THREE.Group | null>; labelRefs: LabelRefs }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const g = inner.current;
    if (!g) return;
    g.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    for (const n of NETWORK_NODES) {
      const el = labelRefs.current[n.id];
      if (!el) continue;
      v.fromArray(n.position);
      g.localToWorld(v);
      v.project(camera);
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + 22).toFixed(1)}px, 0) translateX(-50%)`;
    }
  });
  return null;
}
