import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Which workspace the app is showing: your own (null), or one you were added to as a labeller. */
interface WorkspaceState {
  active: { id: string; name: string } | null;
  setActive: (ws: { id: string; name: string } | null) => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist((set) => ({ active: null, setActive: (active) => set({ active }) }), { name: "jt-workspace" }),
);

export const activeWorkspaceId = () => useWorkspaceStore.getState().active?.id ?? null;
