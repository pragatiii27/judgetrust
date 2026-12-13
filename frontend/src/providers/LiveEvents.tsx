import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ek } from "@/lib/evalQueries";
import type { RunDetail, RunSummary } from "@/lib/types";
import { useLiveStore } from "@/stores/live";
import { useWorkspaceStore } from "@/stores/workspace";
import { IS_DEMO } from "@/lib/demo";

/** One WebSocket per workspace session. Applies run events to the query cache so every
 *  screen (run view, drawer, lists, overview) shows the same live state. Reconnects with backoff
 *  and refetches on reconnect, so missed events can't leave stale numbers on screen. */
export function LiveEvents() {
  const qc = useQueryClient();
  const wsId = useWorkspaceStore((s) => s.active?.id ?? null);

  useEffect(() => {
    if (IS_DEMO) return; // recorded results: nothing is live
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const live = useLiveStore.getState();

    const connect = () => {
      live.setConnection("connecting");
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws${wsId ? `?workspace=${encodeURIComponent(wsId)}` : ""}`);
      ws.onopen = () => {
        retry = 0;
        live.setConnection("open");
        qc.invalidateQueries({ queryKey: ["run"] });
        qc.invalidateQueries({ queryKey: ek.active });
      };
      ws.onmessage = (msg) => {
        let ev: Record<string, any>;
        try {
          ev = JSON.parse(msg.data);
        } catch {
          return;
        }
        handle(ev);
      };
      ws.onclose = (e) => {
        live.setConnection("closed");
        if (stopped || e.code === 4401) return; // 4401 = not logged in
        retry += 1;
        timer = setTimeout(connect, Math.min(15000, 500 * 2 ** retry));
      };
    };

    const handle = (ev: Record<string, any>) => {
      switch (ev.type) {
        case "run.updated": {
          const run = ev.run as RunSummary;
          qc.setQueryData<RunDetail>(ek.run(run.id), (old) => (old ? { ...old, ...run } : old));
          qc.setQueryData<RunSummary[]>(ek.active, (old) => {
            const others = (old ?? []).filter((r) => r.id !== run.id);
            return ["queued", "running", "paused", "interrupted"].includes(run.status) ? [...others, run] : others;
          });
          if (!["queued", "running"].includes(run.status)) live.setActivity(run.id, null);
          qc.invalidateQueries({ queryKey: ek.metrics(run.id) });
          qc.invalidateQueries({ queryKey: ["experiments"] });
          qc.invalidateQueries({ queryKey: ["runs", "all"] });
          qc.invalidateQueries({ queryKey: ek.overview });
          break;
        }
        case "case.updated":
          qc.invalidateQueries({ queryKey: ["run", ev.run_id, "cases"] });
          qc.invalidateQueries({ queryKey: ["run", ev.run_id, "case", ev.case.id] });
          break;
        case "run.activity":
          live.setActivity(ev.run_id, { case_idx: ev.case_idx, operation: ev.operation, since: ev.since });
          break;
        case "log":
          live.pushLog(ev.run_id, { ts: ev.ts, level: ev.level, message: ev.message });
          qc.invalidateQueries({ queryKey: ek.logs(ev.run_id) });
          break;
      }
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [qc, wsId]);

  return null;
}
