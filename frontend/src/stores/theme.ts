import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_PALETTE, type PaletteId } from "@/lib/palettes";
import type { ThemeChoice } from "@/lib/types";

export type Render3D = "high" | "low" | "off";

interface ThemeState {
  theme: ThemeChoice;
  palette: PaletteId;
  reducedMotion: boolean;
  render3d: Render3D;
  setTheme: (t: ThemeChoice) => void;
  setPalette: (p: PaletteId) => void;
  setReducedMotion: (v: boolean) => void;
  setRender3d: (v: Render3D) => void;
}

/** Stored locally so the theme applies before login and before the API answers.
 *  Logged-in changes are also saved to the backend (see useSyncTheme). */
export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: "dark",
      palette: DEFAULT_PALETTE,
      reducedMotion: false,
      render3d: "high",
      setTheme: (theme) => set({ theme }),
      setPalette: (palette) => set({ palette }),
      setReducedMotion: (reducedMotion) => set({ reducedMotion }),
      setRender3d: (render3d) => set({ render3d }),
    }),
    { name: "jt-theme" },
  ),
);

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): "light" | "dark" {
  return choice === "system" ? (prefersDark ? "dark" : "light") : choice;
}

export function applyTheme(choice: ThemeChoice, reducedMotion: boolean, palette: PaletteId = DEFAULT_PALETTE) {
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const root = document.documentElement;
  root.classList.toggle("dark", resolveTheme(choice, prefersDark) === "dark");
  root.classList.toggle("reduce-motion", reducedMotion);
  root.dataset.palette = palette;
}
