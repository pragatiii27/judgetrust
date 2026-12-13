import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { layout3d } from "@/components/three/FailureGraph3D";
import type { GraphNode, StudyResults } from "@/lib/adaptive";
import type { BiasResults } from "@/lib/reliability";
import { RUN } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const node = (id: string, idx: number, round: number, verdict: string, mutation: string | null, human: "confirmed" | "rejected" | "unlabeled" | null = null) => ({
  id,
  idx,
  prompt: `Prompt ${idx}`,
  verdict,
  mutation,
  depth: mutation ? 1 : 0,
  seed_idx: 0,
  round,
  human,
});

const strat = (strategy: "fixed" | "random" | "adaptive", failures: number, human = { confirmed: 0, rejected: 0, unlabeled: failures }) => ({
  strategy,
  run: { ...RUN, id: `r-${strategy}` },
  budget: 10,
  calls: 10,
  decided: 10,
  failures,
  failure_rate: { value: failures / 10, ci: [0.05, 0.6] as [number, number] },
  distinct_items_failed: Math.min(failures, 2),
  human,
  curve: Array.from({ length: 10 }, (_, i) => ({ call: i + 1, failures: Math.round(((i + 1) / 10) * failures) })),
  by_mutation: [
    { mutation: "original", name: "Original item", failures: 0, tries: 5 },
    { mutation: "distractor", name: "Distractor", failures, tries: 5 },
  ],
  graph: {
    nodes: [node("a", 0, 0, "pass", null), node("b", 1, 1, "fail", "distractor", "rejected")],
    edges: [{ from: "a", to: "b", mutation: "distractor" }],
  },
});

const STUDY: StudyResults = {
  id: "st1",
  name: "Failure discovery",
  created_at: "2026-12-12T10:00:00Z",
  target_model: "qwen2.5:1.5b",
  judge_model: "qwen2.5:3b",
  dataset: "Sample · Question answering",
  criteria: ["correctness"],
  seed: 1,
  round_size: 5,
  mutations: [{ id: "distractor", name: "Distractor", description: "Adds an irrelevant sentence." }],
  generator_model: "llama3.2:3b",
  strategies: [
    strat("fixed", 0),
    strat("random", 2),
    { ...strat("adaptive", 5, { confirmed: 3, rejected: 1, unlabeled: 1 }), generator_calls: 3, rewrites: 2, rewrites_rejected: 1 },
  ],
};

const BIAS: BiasResults = {
  run: { id: "b1", status: "completed", experiment_name: "Bias", judge_model: "qwen2.5:3b", done_cases: 12, total_cases: 12 },
  kind: "verbosity",
  criterion: "correctness",
  source: "QA · run #1 (qwen2.5:1.5b)",
  summary: { n: 12, unchanged: 4, flipped_to_pass: 8, flipped_to_fail: 0, undecided: 0, flip_rate: { value: 8 / 12, ci: [0.39, 0.86] }, mcnemar_p: 0.0078, favours_longer: true, favours_shorter: false },
  items: [],
};

function setup() {
  mockApi((url) => {
    if (url.endsWith("/api/adaptive/st1")) return { status: 200, body: STUDY };
    if (url.endsWith("/api/adaptive")) return { status: 200, body: [] };
    if (url.endsWith("/api/bias/b1")) return { status: 200, body: BIAS };
    if (url.endsWith("/api/bias")) return { status: 200, body: [] };
    if (url.endsWith("/api/reliability/scopes")) return { status: 200, body: [{ judge_model: "qwen2.5:3b", judged: 10, labeled: 0, criteria: [] }] };
    if (url.endsWith("/api/comparisons")) return { status: 200, body: [] };
    if (url.endsWith("/api/models/status")) return { status: 200, body: { reachable: true, models: [], url: "", version: "x", error: null, checked_at: "" } };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
}

describe("Adaptive testing", () => {
  it("compares strategies and separates judge failures from human-confirmed ones", async () => {
    setup();
    renderAt("/app/adaptive/st1");
    const table = await screen.findByRole("table", { name: "Strategy results" });
    const adaptiveRow = within(table).getByRole("link", { name: "adaptive" }).closest("tr")!;
    expect(adaptiveRow).toHaveTextContent("3 / 1 / 1");
    expect(screen.getByRole("img", { name: "Cumulative failures per strategy" })).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "adaptive: 5 in 10 calls")).toBeInTheDocument();
    const graph = screen.getByRole("img", { name: /Failure graph for the adaptive strategy/ });
    await userEvent.hover(within(graph).getByLabelText("Case 2: fail, distractor"));
    expect(screen.getByText(/round 2 · distractor · fail · rejected/)).toBeInTheDocument();
    // The generator's extra calls are shown next to the budget, not inside it.
    expect(screen.getByText(/rewrites by llama3\.2:3b/)).toBeInTheDocument();
    expect(adaptiveRow).toHaveTextContent("10/10+3 generator · 2 rewrites used, 1 rejected");
    // No WebGL in this test browser: the 3D switch isn't offered, the 2D graph is the view.
    expect(screen.queryByRole("radiogroup", { name: "Graph view" })).not.toBeInTheDocument();
  });

  it("lays out the 3D graph with each seed item and its mutations in one column", () => {
    const node = (id: string, round: number, seed: number, idx: number): GraphNode => ({
      id, idx, round, seed_idx: seed, prompt: "", verdict: "pass", mutation: round ? "typos" : null, depth: round, human: null,
    });
    const pos = layout3d([node("a", 0, 0, 0), node("b", 0, 3, 1), node("a1", 1, 0, 2), node("a2", 2, 0, 3)]);
    const [ax, ay, az] = pos.get("a")!;
    const [a1x, a1y, a1z] = pos.get("a1")!;
    expect([a1x, a1z]).toEqual([ax, az]); // same seed, same column
    expect(a1y).toBeLessThan(ay); // later rounds lower down
    expect(pos.get("a2")![1]).toBeLessThan(a1y);
    expect(pos.get("b")![0]).not.toBeCloseTo(ax); // another seed, another column
  });

  it("new study form needs a model before it can run checks", async () => {
    setup();
    renderAt("/app/adaptive");
    expect(await screen.findByText("Pick the model to test.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /run checks/i })).toBeDisabled();
    // The generator is optional: templates only by default.
    expect(screen.getByLabelText("Generator (optional)")).toHaveValue("");
  });
});

describe("Bias tests", () => {
  it("reports a verbosity bias plainly, with an interval", async () => {
    setup();
    renderAt("/app/reliability?tab=bias&bias=b1");
    expect(await screen.findByText(/favours longer answers/)).toBeInTheDocument();
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    expect(screen.getByText(/fail → pass 8/)).toBeInTheDocument();
    expect(screen.getByText(/Fewer than 20 items/)).toBeInTheDocument();
  });
});
