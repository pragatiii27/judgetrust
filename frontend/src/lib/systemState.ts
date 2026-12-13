import type { NodeState, NodeStates } from "@/components/three/networkModel";
import type { AppSettings, OllamaStatus, OverviewStats, RunSummary } from "./types";

export interface WorkspaceFacts {
  stats?: OverviewStats;
  activeRuns?: RunSummary[];
}

/** Maps real application state to network node states. Pure, so it's unit-tested.
 *  Modules that don't exist yet report "idle" with an honest reason. */
export function deriveSystemState(
  ollama: OllamaStatus | undefined,
  settings: AppSettings | undefined,
  facts: WorkspaceFacts = {},
): NodeStates {
  const models = new Set(ollama?.models.map((m) => m.name) ?? []);

  const modelNode = (role: "target" | "judge", chosen: string | null | undefined): NodeState => {
    if (!ollama) return { status: "idle", detail: "Checking Ollama…" };
    if (!ollama.reachable)
      return {
        status: "disconnected",
        detail: ollama.error ?? "Ollama is not reachable.",
        href: "/app/settings",
        hrefLabel: "Model settings",
      };
    if (models.size === 0)
      return {
        status: "attention",
        detail: "Ollama is running but no models are installed.",
        href: "/app/settings",
        hrefLabel: "How to install a model",
      };
    if (chosen && !models.has(chosen))
      return {
        status: "attention",
        detail: `Default ${role} model "${chosen}" is not installed anymore.`,
        href: "/app/settings",
        hrefLabel: "Choose another",
      };
    if (chosen) return { status: "ready", detail: `Default ${role}: ${chosen}`, href: "/app/settings", hrefLabel: "Change" };
    return {
      status: "connected",
      detail: `${models.size} model${models.size === 1 ? "" : "s"} available. No default ${role} chosen yet.`,
      href: "/app/settings",
      hrefLabel: "Pick a default",
    };
  };

  const running = facts.activeRuns?.find((r) => r.status === "running");
  const waiting = facts.activeRuns?.filter((r) => r.status !== "running") ?? [];
  const stats = facts.stats;
  const failedRuns = stats?.runs_by_status.failed ?? 0;
  const completedRuns = stats?.runs_by_status.completed ?? 0;

  const target = modelNode("target", settings?.default_target_model);
  const judge = modelNode("judge", settings?.default_judge_model);
  if (running) {
    target.status = running.phase === "target" ? "running" : target.status;
    judge.status = running.phase === "judge" ? "running" : judge.status;
  }

  return {
    target,
    judge,
    dataset:
      stats === undefined
        ? { status: "idle", detail: "Loading…" }
        : stats.datasets > 0
          ? { status: "ready", detail: `${stats.datasets} dataset${stats.datasets === 1 ? "" : "s"} available.`, href: "/app/settings", hrefLabel: "Manage datasets" }
          : { status: "attention", detail: "No datasets yet. Import one or add the samples.", href: "/app/evaluations/new", hrefLabel: "Add a dataset" },
    engine: running
      ? {
          status: "running",
          detail: `${running.experiment_name}: ${running.done_cases}/${running.total_cases} cases (${running.phase === "judge" ? "judging" : "collecting answers"}).`,
          href: `/app/runs/${running.id}`,
          hrefLabel: "Open run",
        }
      : waiting.length
        ? {
            status: "attention",
            detail: `${waiting.length} run(s) paused, queued or interrupted.`,
            href: `/app/runs/${waiting[0].id}`,
            hrefLabel: "Open run",
          }
        : failedRuns && !completedRuns
          ? { status: "failed", detail: `${failedRuns} run(s) failed.`, href: "/app/history", hrefLabel: "See history" }
          : completedRuns
            ? { status: "completed", detail: `${completedRuns} run(s) completed; nothing running now.`, href: "/app/evaluations", hrefLabel: "View evaluations" }
            : { status: "idle", detail: "No evaluations have run yet.", href: "/app/evaluations/new", hrefLabel: "Start one" },
    human: { status: "idle", detail: "No human labels yet. Blind labelling arrives in Phase 5." },
    reliability: {
      status: "idle",
      detail: "Insufficient evidence: there are no human-labelled cases to compare the judge against.",
    },
  };
}
