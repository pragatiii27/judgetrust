import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Reads the theme tokens straight from globals.css and checks WCAG AA contrast,
 *  so a palette change can't quietly make text unreadable. */
const css = readFileSync(resolve(__dirname, "../src/styles/globals.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`no block for ${selector}`);
  const body = css.slice(start, css.indexOf("}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)) out[m[1]] = m[2];
  return out;
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (rgb: number[]) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** A 15% tint of `c` laid over `bg`, like bg-success/15. */
const tint = (c: number[], bg: number[], a = 0.15) => c.map((v, i) => v * a + bg[i] * (1 - a));

const TEXT = ["fg", "fg-muted", "accent-text", "violet", "success", "warning", "error", "cyan"];

for (const [name, sel] of [
  ["gold light", ":root"],
  ["gold dark", ".dark"],
  ["nebula light", '[data-palette="nebula"]'],
  ["nebula dark", '[data-palette="nebula"].dark,\n[data-palette="nebula"] .dark'],
  ["aurora light", '[data-palette="aurora"]'],
  ["aurora dark", '[data-palette="aurora"].dark,\n[data-palette="aurora"] .dark'],
] as const) {
  describe(`${name} theme contrast`, () => {
    const t = block(sel);
    const surfaces = ["bg", "surface", "surface-2"].map((s) => hex(t[s]));

    it.each(TEXT)("--%s is readable on every surface and its own tint", (token) => {
      const fg = hex(t[token]);
      for (const s of surfaces) {
        expect(ratio(fg, s)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(fg, tint(fg, s))).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("defines every token", () => {
      for (const k of [...TEXT, "bg", "surface", "surface-2", "accent", "accent-fg", "error-fill"]) expect(t[k], k).toBeDefined();
    });

    it("text on the accent fill is readable", () => {
      expect(ratio(hex(t["accent-fg"]), hex(t.accent))).toBeGreaterThanOrEqual(4.5);
    });

    it("white text on the error fill is readable", () => {
      expect(ratio([1, 1, 1], hex(t["error-fill"]))).toBeGreaterThanOrEqual(4.5);
    });
  });
}
