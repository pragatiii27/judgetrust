/** Colour palettes. The CSS tokens live in styles/globals.css under [data-palette="…"];
 *  this file holds what JavaScript needs: names, swatches and the light colours for 3D/canvas scenes. */

export type PaletteId = "nebula" | "gold" | "aurora";

export interface Palette {
  id: PaletteId;
  label: string;
  /** Two swatch colours for the picker. */
  swatch: [string, string];
  /** Fibre colours (RGB 0–255) for the hero light: main, second, and the bright pulse. */
  light: { a: [number, number, number]; b: [number, number, number]; pulse: [number, number, number] };
}

export const PALETTES: Palette[] = [
  {
    id: "nebula",
    label: "Nebula",
    swatch: ["#8b7bff", "#5fd8e8"],
    light: { a: [139, 123, 255], b: [95, 216, 232], pulse: [214, 226, 255] },
  },
  {
    id: "gold",
    label: "Gold",
    swatch: ["#e8b65a", "#c9852b"],
    light: { a: [232, 182, 90], b: [214, 150, 70], pulse: [255, 220, 150] },
  },
  {
    id: "aurora",
    label: "Aurora",
    swatch: ["#5be3b0", "#7fd0e0"],
    light: { a: [91, 227, 176], b: [127, 208, 224], pulse: [205, 255, 232] },
  },
];

export const DEFAULT_PALETTE: PaletteId = "nebula";

export function getPalette(id: string | undefined): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}
