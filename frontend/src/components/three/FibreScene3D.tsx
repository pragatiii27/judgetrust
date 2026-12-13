import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Palette } from "@/lib/palettes";
import type { Render3D } from "@/stores/theme";

/**
 * The hero light in 3D. Fibres come in from deep space on the left, meet at one bright core
 * inside two rings, and leave to the right as a single beam: many verdicts, one checked answer.
 *
 * Interaction: the scene leans towards the pointer, you can drag to turn it (it eases back),
 * and clicking the core sends a burst of light down every fibre. Scrolling the page turns it a little.
 *
 * Cheap on purpose: every fibre is one LineSegments draw call with a small shader that moves the
 * light along it; no post-processing. Loaded lazily; the 2D canvas is the fallback.
 */

/** hero: inside the hero. page: fixed behind the whole landing page, flown through by scrolling.
 *  panel: the login side panel. banner: the Overview welcome band. */
export type FibreLayout = "hero" | "page" | "panel" | "banner";

export interface FibreScene3DProps {
  palette: Palette;
  quality: Exclude<Render3D, "off">;
  paused: boolean;
  layout: FibreLayout;
  /** Coarse pointers (touch) don't get drag-to-rotate, so the page still scrolls. */
  allowDrag: boolean;
  onContextLost: () => void;
}

const v3 = (c: readonly number[]) => new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);

/** Seeded PRNG so the composition is stable between loads. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERT = /* glsl */ `
  attribute float aT;
  attribute float aSeed;
  attribute float aAlt;
  varying float vT;
  varying float vSeed;
  varying float vAlt;
  void main() {
    vT = aT; vSeed = aSeed; vAlt = aAlt;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBurst;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uPulse;
  varying float vT;
  varying float vSeed;
  varying float vAlt;
  void main() {
    // Strands brighten as they approach the core (at t = 0.72) and fade towards both ends.
    float near = 1.0 - smoothstep(0.0, 0.72, abs(vT - 0.72));
    float base = 0.05 + near * 0.22 + vSeed * 0.05;
    // A travelling packet of light; each strand has its own phase and speed.
    float speed = 0.06 + vSeed * 0.09 + uBurst * 0.5;
    float head = fract(uTime * speed + vSeed * 7.13);
    float d = vT - head;
    float pulse = smoothstep(-0.07, 0.0, d) * (1.0 - smoothstep(0.0, 0.006, d));
    vec3 col = mix(uA, uB, vAlt);
    vec3 c = col * (base + uBurst * 0.35) + uPulse * pulse * (0.6 + near);
    float a = base + pulse * 0.9 + uBurst * 0.25;
    gl_FragColor = vec4(c, a);
  }
`;

const GRID_VERT = /* glsl */ `
  varying vec2 vXZ;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vXZ = position.xy;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
const GRID_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vXZ;
  void main() {
    // Thin lines every unit, drifting slowly towards the viewer; fading out with distance.
    vec2 p = vXZ + vec2(0.0, uTime * 0.25);
    vec2 g = abs(fract(p) - 0.5) / fwidth(p);
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    float fade = 1.0 - smoothstep(3.0, 22.0, length(vXZ));
    gl_FragColor = vec4(uColor * line, line * fade * 0.35);
  }
`;

/** Example numbers floating around the light. Labelled as examples; the same story is told in "How it works". */
const CARDS = [
  { pos: [-0.2, 1.95, 0.5], label: "Judge verdict", value: "Pass", sub: "confidence 0.91", tone: "ok", href: "#how" },
  { pos: [2.75, -1.7, 0.2], label: "Your label, given blind", value: "Fail", sub: "91 = 7 × 13, not prime", tone: "bad", href: "#how" },
  { pos: [2.05, 0.95, -0.5], label: "Judge–human agreement", value: "85%", sub: "95% CI 71–93% · n = 40", tone: "accent", href: "#reliability" },
] as const;

/** Moves the DOM cards so they sit on their 3D anchors: projected to the screen every frame,
 *  scaled by depth and leaning with the scene's rotation. Plain DOM, so text stays crisp. */
function CardTracker({ els, fade, anchorGroup }: { els: React.MutableRefObject<(HTMLDivElement | null)[]>; fade: React.MutableRefObject<number>; anchorGroup: React.RefObject<THREE.Group | null> }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const g = anchorGroup.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    CARDS.forEach((c, i) => {
      const el = els.current[i];
      if (!el) return;
      v.set(c.pos[0], c.pos[1] + Math.sin(t * 0.8 + i * 2.1) * 0.12, c.pos[2]);
      g.localToWorld(v);
      const dist = camera.position.distanceTo(v);
      v.project(camera);
      const x = ((v.x + 1) / 2) * size.width;
      const y = ((1 - v.y) / 2) * size.height;
      const s = THREE.MathUtils.clamp(11 / dist, 0.6, 1.5);
      const ry = THREE.MathUtils.radToDeg(g.rotation.y) * 0.6;
      const rx = -THREE.MathUtils.radToDeg(g.rotation.x) * 0.6;
      el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) perspective(800px) rotateY(${ry}deg) rotateX(${rx}deg) scale(${s})`;
      const o = v.z > 1 ? 0 : fade.current;
      el.style.opacity = String(o);
      el.style.visibility = o < 0.02 ? "hidden" : "visible";
      el.style.zIndex = String(Math.round(100 - dist));
    });
  });
  return null;
}

/** The DOM side of the example cards; positioned by CardTracker. */
function FloatingCards({ els }: { els: React.MutableRefObject<(HTMLDivElement | null)[]> }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {CARDS.map((c, i) => (
        <div
          key={c.label}
          ref={(el) => {
            els.current[i] = el;
          }}
          onClick={() => document.querySelector(c.href)?.scrollIntoView({ behavior: "smooth" })}
          className="pointer-events-auto absolute left-0 top-0 w-[200px] cursor-pointer select-none will-change-transform"
          style={{ visibility: "hidden" }}
        >
          <div className="jt-glass rounded-2xl p-4 text-left text-fg shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:scale-[1.05] hover:shadow-[0_0_40px_-6px_var(--accent)]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
              <span>{c.label}</span>
              <span className="rounded-full border border-border px-1.5 py-px text-[10px]">example</span>
            </div>
            <div
              className={
                c.tone === "ok"
                  ? "jt-display mt-2 text-4xl text-success"
                  : c.tone === "bad"
                    ? "jt-display mt-2 text-4xl text-error"
                    : "jt-display mt-2 text-4xl text-accent-text"
              }
            >
              {c.value}
            </div>
            <div className="mt-1 text-[11px] text-fg-muted">{c.sub}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function buildFibres(count: number, samples: number) {
  const r = rng(7);
  const pos: number[] = [];
  const t: number[] = [];
  const seed: number[] = [];
  const alt: number[] = [];
  const core = new THREE.Vector3(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const k = i / (count - 1);
    // Entry points on a wide fan behind and to the left of the core.
    const ang = (k - 0.5) * Math.PI * 1.15 + (r() - 0.5) * 0.15;
    const depth = (r() - 0.5) * 9;
    const start = new THREE.Vector3(-11 - r() * 5, Math.sin(ang) * 9, depth);
    const c1 = new THREE.Vector3(-6 + r() * 2, start.y * (0.35 + r() * 0.2), start.z * 0.5);
    const c2 = new THREE.Vector3(-1.6 - r() * 0.8, start.y * 0.05, start.z * 0.05);
    const inCurve = new THREE.CubicBezierCurve3(start, c1, c2, core);
    const spread = (r() - 0.5) * 0.35;
    const out = new THREE.QuadraticBezierCurve3(
      core,
      new THREE.Vector3(9, spread * 0.3, spread * 0.3),
      new THREE.Vector3(34, spread * 2, spread * 1.5),
    );
    const inN = Math.round(samples * 0.72);
    const pts = [...inCurve.getPoints(inN), ...out.getPoints(samples - inN).slice(1)];
    const s = r();
    const a = r() < 0.38 ? 1 : 0;
    for (let j = 0; j < pts.length - 1; j++) {
      const p0 = pts[j];
      const p1 = pts[j + 1];
      pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      t.push(j / (pts.length - 1), (j + 1) / (pts.length - 1));
      seed.push(s, s);
      alt.push(a, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aT", new THREE.Float32BufferAttribute(t, 1));
  g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 1));
  g.setAttribute("aAlt", new THREE.Float32BufferAttribute(alt, 1));
  return g;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.12, "rgba(255,255,255,0.55)");
  g.addColorStop(0.4, "rgba(255,255,255,0.1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Shared state between DOM pointer handlers and the render loop. */
interface Pointer {
  x: number;
  y: number;
  dragging: boolean;
  dragYaw: number;
  dragPitch: number;
  lastX: number;
  lastY: number;
}

function Scene({
  palette,
  quality,
  layout,
  pointer,
  cardEls,
}: Pick<FibreScene3DProps, "palette" | "quality" | "layout"> & {
  pointer: React.MutableRefObject<Pointer>;
  cardEls: React.MutableRefObject<(HTMLDivElement | null)[]>;
}) {
  const group = useRef<THREE.Group>(null);
  const holder = useRef<THREE.Group>(null);
  const ring1 = useRef<THREE.Mesh>(null);
  const ring2 = useRef<THREE.Mesh>(null);
  const glow = useRef<THREE.Sprite>(null);
  const stars = useRef<THREE.Points>(null);
  const burst = useRef(0);
  const cardFade = useRef(1);
  const hovered = useRef(false);
  const { size, camera, invalidate } = useThree();

  const count = quality === "high" ? 220 : 120;
  const fibres = useMemo(() => buildFibres(count, quality === "high" ? 90 : 60), [count, quality]);
  const tex = useMemo(glowTexture, []);
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uBurst: { value: 0 },
          uA: { value: v3(palette.light.a) },
          uB: { value: v3(palette.light.b) },
          uPulse: { value: v3(palette.light.pulse) },
        },
      }),
    [palette],
  );
  const gridMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GRID_VERT,
        fragmentShader: GRID_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: v3(palette.light.b) }, uTime: { value: 0 } },
      }),
    [palette],
  );
  const starGeo = useMemo(() => {
    const r = rng(3);
    const n = quality === "high" ? 900 : 400;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (r() - 0.5) * 50;
      p[i * 3 + 1] = (r() - 0.5) * 30;
      p[i * 3 + 2] = -6 - r() * 25;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, [quality]);

  useEffect(() => () => {
    fibres.dispose();
    mat.dispose();
    gridMat.dispose();
    tex.dispose();
    starGeo.dispose();
  }, [fibres, mat, gridMat, tex, starGeo]);

  // Where the core sits on screen: right of the headline on wide screens, above it on phones.
  const narrow = size.width < 768;
  const anchor: [number, number, number] =
    layout === "panel"
      ? [0.6, 0.9, 0]
      : layout === "banner"
        ? narrow
          ? [2.2, 0.6, 0]
          : [4.6, 0, 0]
        : narrow
          ? [0.6, 2.6, 0]
          : [2.6, 0.7, 0];
  // Palette values are sRGB; tell three.js so they aren't washed out.
  const srgb = (c: readonly number[]) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
  const colA = useMemo(() => srgb(palette.light.a), [palette]);
  const colB = useMemo(() => srgb(palette.light.b), [palette]);
  const colPulse = useMemo(() => srgb(palette.light.pulse), [palette]);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const d = Math.min(dt, 0.05);
    mat.uniforms.uTime.value = state.clock.elapsedTime;
    gridMat.uniforms.uTime.value = state.clock.elapsedTime;
    // The example cards belong to the hero; they fade out as you scroll away from it.
    cardFade.current = size.width < 768 ? 0 : Math.max(0, 1 - window.scrollY / (window.innerHeight * 0.55));
    burst.current = Math.max(0, burst.current - d * 0.9);
    mat.uniforms.uBurst.value = burst.current;

    const p = pointer.current;
    if (!p.dragging) {
      // Drag rotation eases back towards rest.
      p.dragYaw *= 1 - Math.min(1, d * 1.4);
      p.dragPitch *= 1 - Math.min(1, d * 1.4);
    }
    const k = Math.min(1, d * 3); // how fast things catch up with scroll and pointer
    let targetY = p.x * 0.28 + p.dragYaw;
    let targetX = -p.y * 0.16 + p.dragPitch;
    let camZ = layout === "banner" ? 9 : layout === "panel" ? 12 : 11;
    let ringScale = 1;
    const h = holder.current;
    if (layout === "page") {
      // The whole landing page is one flight: the light swings from side to side, turns, sinks
      // back and the camera dives in and out as you scroll from the top to the bottom.
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pp = Math.min(1, window.scrollY / max);
      const heroT = Math.min(1, window.scrollY / window.innerHeight);
      const swing = Math.cos(pp * Math.PI * 2.5);
      const ax = narrow ? 0.6 + swing * 1.1 : swing * 2.8;
      // Near the end it sinks below the closing headline, so the text stays readable.
      const sink = THREE.MathUtils.smoothstep(pp, 0.85, 1) * 1.8;
      const ay = (narrow ? 2.6 : 0.7) * (1 - heroT) + Math.sin(pp * Math.PI * 3) * 0.7 - sink;
      const az = -Math.sin(pp * Math.PI) * 3;
      if (h) {
        h.position.x += (ax - h.position.x) * k;
        h.position.y += (ay - h.position.y) * k;
        h.position.z += (az - h.position.z) * k;
      }
      targetY += pp * Math.PI * 1.4;
      targetX += Math.sin(pp * Math.PI * 2) * 0.35;
      camZ = 11 - heroT * 1.2 - Math.sin(pp * Math.PI) * 1.6;
      ringScale = 1 + pp * 1.3;
      if (stars.current) stars.current.position.z = pp * 16;
    } else if (layout === "hero") {
      const scroll = Math.min(window.scrollY / window.innerHeight, 1.5);
      targetY -= scroll * 0.5;
      targetX += scroll * 0.12;
      camZ -= scroll * 2.2;
    }
    g.rotation.y += (targetY - g.rotation.y) * k;
    g.rotation.x += (targetX - g.rotation.x) * k;
    // A slow, constant drift keeps it alive even when nothing is touched.
    g.rotation.z = Math.sin(state.clock.elapsedTime * 0.15) * 0.03;
    camera.position.z += (camZ - camera.position.z) * k;
    for (const r of [ring1.current, ring2.current]) {
      if (r) r.scale.setScalar(r.scale.x + (ringScale - r.scale.x) * k);
    }

    if (ring1.current) ring1.current.rotation.z += d * 0.12;
    if (ring2.current) ring2.current.rotation.z -= d * 0.07;
    if (glow.current) {
      const s = 2.6 + Math.sin(state.clock.elapsedTime * 1.6) * 0.12 + burst.current * 2.2 + (hovered.current ? 0.5 : 0);
      glow.current.scale.setScalar(s);
    }
    if (stars.current) {
      stars.current.position.x = -p.x * 0.6;
      stars.current.position.y = -p.y * 0.4;
    }
  });

  const onCore = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    burst.current = 1;
    invalidate();
  };

  const showCards = (layout === "hero" || layout === "page") && !narrow;
  if (!showCards) cardFade.current = 0;
  return (
    <>
      {showCards && <CardTracker els={cardEls} fade={cardFade} anchorGroup={group} />}
      <points ref={stars} geometry={starGeo}>
        <pointsMaterial size={0.06} color={colB} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <group ref={holder} position={anchor}>
        {layout !== "banner" && layout !== "panel" && (
          // A perspective grid floor under the light, for depth.
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-2, -3.4, 0]} material={gridMat}>
            <planeGeometry args={[60, 60, 1, 1]} />
          </mesh>
        )}
        <group ref={group}>
          <lineSegments geometry={fibres} material={mat} />
          <mesh ref={ring1} rotation={[0.25, -0.5, 0]}>
            <torusGeometry args={[1.45, 0.012, 8, 160]} />
            <meshBasicMaterial color={colA} transparent opacity={0.75} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <mesh ref={ring2} rotation={[-0.35, 0.45, 0]}>
            <torusGeometry args={[2.3, 0.006, 6, 200]} />
            <meshBasicMaterial color={colB} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
          </mesh>
          <sprite ref={glow} scale={2.6}>
            <spriteMaterial map={tex} color={colA} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
          </sprite>
          {/* The core is the one clickable thing in the scene. */}
          <mesh
            onClick={onCore}
            onPointerOver={() => {
              hovered.current = true;
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              hovered.current = false;
              document.body.style.cursor = "";
            }}
          >
            <sphereGeometry args={[0.13, 24, 24]} />
            <meshBasicMaterial color={colPulse} />
          </mesh>
          {/* Bigger invisible target so the core is easy to hit. */}
          <mesh onClick={onCore} visible={false}>
            <sphereGeometry args={[0.7, 12, 12]} />
          </mesh>
        </group>
      </group>
    </>
  );
}

export default function FibreScene3D(props: FibreScene3DProps) {
  const { palette, quality, paused, layout, allowDrag, onContextLost } = props;
  const pointer = useRef<Pointer>({ x: 0, y: 0, dragging: false, dragYaw: 0, dragPitch: 0, lastX: 0, lastY: 0 });
  const cardEls = useRef<(HTMLDivElement | null)[]>([]);
  const wrap = useRef<HTMLDivElement>(null);

  // Lean towards the pointer anywhere over the section, not only over the canvas.
  useEffect(() => {
    // The page-wide scene follows the pointer anywhere in the window; the others only over their section.
    const el: HTMLElement | Window | null | undefined = layout === "page" ? window : wrap.current?.parentElement;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const r =
        el instanceof Window ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } : el.getBoundingClientRect();
      const p = pointer.current;
      p.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      p.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (p.dragging) {
        p.dragYaw = THREE.MathUtils.clamp(p.dragYaw + (e.clientX - p.lastX) * 0.006, -1.2, 1.2);
        p.dragPitch = THREE.MathUtils.clamp(p.dragPitch + (e.clientY - p.lastY) * 0.004, -0.6, 0.6);
        p.lastX = e.clientX;
        p.lastY = e.clientY;
      }
    };
    const leave = () => {
      pointer.current.x = 0;
      pointer.current.y = 0;
    };
    const up = () => {
      pointer.current.dragging = false;
    };
    el.addEventListener("pointermove", move as EventListener);
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointermove", move as EventListener);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("pointerup", up);
    };
  }, [layout]);

  return (
    <div
      ref={wrap}
      className="absolute inset-0"
      style={{ cursor: allowDrag ? "grab" : undefined, touchAction: allowDrag ? "none" : "pan-y" }}
      onPointerDown={(e) => {
        if (!allowDrag || e.button !== 0) return;
        const p = pointer.current;
        p.dragging = true;
        p.lastX = e.clientX;
        p.lastY = e.clientY;
      }}
    >
      <Canvas
        frameloop={paused ? "never" : "always"}
        dpr={quality === "high" ? [1, 1.6] : 1}
        gl={{ antialias: quality === "high", alpha: true, powerPreference: "low-power" }}
        camera={{ position: [0, 0, layout === "panel" ? 12 : 11], fov: 42 }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            onContextLost();
          });
        }}
        aria-hidden="true"
      >
        <Scene palette={palette} quality={quality} layout={layout} pointer={pointer} cardEls={cardEls} />
      </Canvas>
      {(layout === "hero" || layout === "page") && <FloatingCards els={cardEls} />}
    </div>
  );
}
