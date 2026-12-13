import { create } from "zustand";
import type { LogEntry } from "@/lib/types";

export type Connection = "connecting" | "open" | "closed";

interface LiveState {
  connection: Connection;
  /** What the runner is doing right now, per run. */
  activity: Record<string, { case_idx: number | null; operation: string; since: string }>;
  /** Recent log lines received over the socket, per run (the Logs tab also refetches from the API). */
  logs: Record<string, LogEntry[]>;
  setConnection: (c: Connection) => void;
  setActivity: (runId: string, a: { case_idx: number | null; operation: string; since: string } | null) => void;
  pushLog: (runId: string, l: LogEntry) => void;
}

export const useLiveStore = create<LiveState>()((set) => ({
  connection: "connecting",
  activity: {},
  logs: {},
  setConnection: (connection) => set({ connection }),
  setActivity: (runId, a) =>
    set((s) => {
      const next = { ...s.activity };
      if (a) next[runId] = a;
      else delete next[runId];
      return { activity: next };
    }),
  pushLog: (runId, l) => set((s) => ({ logs: { ...s.logs, [runId]: [...(s.logs[runId] ?? []), l].slice(-200) } })),
}));
