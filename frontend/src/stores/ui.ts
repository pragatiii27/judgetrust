import { create } from "zustand";

interface UiState {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** The first-visit walkthrough of the workspace. */
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>()((set) => ({
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  tourOpen: false,
  setTourOpen: (tourOpen) => set({ tourOpen }),
}));
