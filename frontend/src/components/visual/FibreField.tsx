import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useVisibility } from "@/hooks/useVisibility";
import { useThemeStore } from "@/stores/theme";
import { getPalette } from "@/lib/palettes";
import { cn } from "@/lib/utils";

/**
 * Golden fibres fanning in from the left, meeting at one lit point inside a ring,
 * and leaving to the right as a single tight beam: many verdicts, one checked answer.
 *
 * Plain 2D canvas (no three.js), so it is cheap on a CPU-only laptop.
 * The strands are drawn once per resize; each frame only adds moving light pulses.
 * Reduced motion or "3D rendering: off" gives the still image. Rendering pauses off-screen.
 */

type Pt = [number, number];
interface Strand {
  pts: Pt[];
  alpha: number;
  width: number;
  /** Second palette colour for some strands. */
  alt: boolean;
}
interface Pulse {
  s: number;
  t: number;
  speed: number;
  len: number;
}

const SAMPLES = 90;
const FOCUS: Pt = [0.68, 0.46];
const MOBILE_FOCUS: Pt = [0.62, 0.2];

/** Tiny seeded PRNG so the composition is the same on every load. */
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

function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function build(w: number, h: number, focus: Pt, count: number): Strand[] {
  const r = rng(7);
  const strands: Strand[] = [];
  for (let i = 0; i < count; i++) {
    const k = i / (count - 1);
    // Entry points fan along the left edge and spill over the top and bottom.
    const start: Pt = [-w * (0.05 + r() * 0.25), h * (-0.35 + k * 1.7) + (r() - 0.5) * h * 0.08];
    const bend = 0.35 + r() * 0.3;
    const c1: Pt = [focus[0] * bend, start[1] + (focus[1] - start[1]) * (0.1 + r() * 0.2)];
    const c2: Pt = [focus[0] * (0.78 + r() * 0.12), focus[1] + (start[1] - focus[1]) * (0.04 + r() * 0.06)];
    // Past the focus the strands stay tight: a narrow beam towards the right edge.
    const spread = (k - 0.5) * h * 0.05 + (r() - 0.5) * h * 0.02;
    const end: Pt = [w * 1.08, focus[1] + spread];
    const pts: Pt[] = [];
    const inN = Math.round(SAMPLES * 0.72);
    for (let j = 0; j <= inN; j++) pts.push(bez(start, c1, c2, focus, j / inN));
    const outN = SAMPLES - inN;
    for (let j = 1; j <= outN; j++) {
      const t = j / outN;
      pts.push([focus[0] + (end[0] - focus[0]) * t, focus[1] + spread * t * t]);
    }
    const edge = Math.abs(k - 0.5) * 2; // 0 centre … 1 outer
    strands.push({ pts, alpha: 0.05 + (1 - edge) * 0.13 + r() * 0.05, width: 0.5 + r() * 0.9, alt: r() < 0.35 });
  }
  return strands;
}

type RGB = readonly [number, number, number];
interface Colors {
  a: RGB;
  b: RGB;
  pulse: RGB;
}

function rgba(a: number, c: RGB) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

function drawStill(ctx: CanvasRenderingContext2D, w: number, h: number, focus: Pt, strands: Strand[], col: Colors) {
  const A = col.a;
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  for (const s of strands) {
    ctx.strokeStyle = rgba(s.alpha, s.alt ? col.b : A);
    ctx.lineWidth = s.width;
    ctx.beginPath();
    ctx.moveTo(s.pts[0][0], s.pts[0][1]);
    for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0], s.pts[i][1]);
    ctx.stroke();
  }
  const R = Math.min(w, h) * 0.17;
  // Wide warm halo.
  const halo = ctx.createRadialGradient(focus[0], focus[1], 0, focus[0], focus[1], R * 3.2);
  halo.addColorStop(0, rgba(0.32, A));
  halo.addColorStop(0.25, rgba(0.08, A));
  halo.addColorStop(1, rgba(0, A));
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  // Eclipse ring: a thin bright rim with a soft glow.
  ctx.save();
  ctx.shadowColor = rgba(0.9, A);
  ctx.shadowBlur = R * 0.35;
  ctx.strokeStyle = rgba(0.55, A);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(focus[0], focus[1], R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = rgba(0.12, col.b);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(focus[0], focus[1], R * 1.55, 0, Math.PI * 2);
  ctx.stroke();
  // The lit point itself.
  const core = ctx.createRadialGradient(focus[0], focus[1], 0, focus[0], focus[1], R * 0.42);
  core.addColorStop(0, rgba(1, col.pulse));
  core.addColorStop(0.18, rgba(0.95, A));
  core.addColorStop(1, rgba(0, A));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(focus[0], focus[1], R * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
}

export function FibreField({
  className,
  focus = FOCUS,
  mobileFocus = MOBILE_FOCUS,
  density = 1,
}: {
  className?: string;
  /** Focal point as a fraction of width and height. Pass a stable (module-level) array. */
  focus?: Pt;
  mobileFocus?: Pt;
  density?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const render3d = useThemeStore((s) => s.render3d);
  const paletteId = useThemeStore((s) => s.palette);
  const visible = useVisibility(wrap, "0px");
  const still = reduced || render3d === "off";

  useEffect(() => {
    const el = canvas.current;
    const box = wrap.current;
    const ctx = el?.getContext("2d");
    if (!el || !box || !ctx) return;

    const col = getPalette(paletteId).light;
    let raf = 0;
    let strands: Strand[] = [];
    let pulses: Pulse[] = [];
    let base: HTMLCanvasElement | null = null;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, render3d === "low" ? 1 : 2);

    const layout = () => {
      w = box.clientWidth;
      h = box.clientHeight;
      if (!w || !h) return;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      const f = w < 768 ? mobileFocus : focus;
      const fp: Pt = [w * f[0], h * f[1]];
      const count = Math.round((w < 768 ? 70 : 150) * density);
      strands = build(w, h, fp, count);
      // Pre-render the still strands once; frames reuse the bitmap.
      base = document.createElement("canvas");
      base.width = el.width;
      base.height = el.height;
      const bctx = base.getContext("2d");
      if (!bctx) return;
      bctx.scale(dpr, dpr);
      drawStill(bctx, w, h, fp, strands, col);
      const r = rng(11);
      pulses = Array.from({ length: Math.round(count * 0.45) }, () => ({
        s: Math.floor(r() * strands.length),
        t: r(),
        speed: 0.0012 + r() * 0.0022,
        len: 4 + Math.floor(r() * 6),
      }));
      paint(0);
    };

    const paint = (dt: number) => {
      if (!base) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.drawImage(base, 0, 0);
      if (still) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      for (const p of pulses) {
        p.t += p.speed * dt;
        if (p.t > 1) {
          p.t -= 1;
          p.s = (p.s + 37) % strands.length;
        }
        const pts = strands[p.s].pts;
        const head = Math.floor(p.t * (pts.length - 1));
        const tail = Math.max(0, head - p.len);
        // Brighter as it nears the focus, fading again on the way out.
        const near = 1 - Math.abs(p.t - 0.72) / 0.72;
        ctx.strokeStyle = rgba(0.25 + near * 0.6, col.pulse);
        ctx.lineWidth = 1.1 + near * 0.8;
        ctx.beginPath();
        ctx.moveTo(pts[tail][0], pts[tail][1]);
        for (let i = tail + 1; i <= head; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
    };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(box);

    if (!still && visible) {
      let last = performance.now();
      const tick = (now: number) => {
        paint(Math.min(now - last, 50) / 16.7);
        last = now;
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [still, visible, render3d, density, focus, mobileFocus, paletteId]);

  return (
    <div ref={wrap} className={cn("pointer-events-none absolute inset-0", className)} aria-hidden="true">
      <canvas ref={canvas} className="size-full" data-testid="fibre-field" />
    </div>
  );
}
