import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FakeWebSocket } from "./setup";
import { CASE, CRITERIA, METRICS, RUN } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

function setup(run = RUN) {
  let current = run;
  const calls: string[] = [];
  mockApi((url, init) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.endsWith("/api/runs/r1")) return { status: 200, body: current };
    if (url.endsWith("/api/runs/r1/metrics")) return { status: 200, body: METRICS };
    // Any single case (the inspector can step to c3 with the arrow keys).
    const one = url.match(/\/api\/runs\/r1\/cases\/(c\d+)/);
    if (one) return { status: 200, body: { ...CASE, id: one[1] } };
    if (url.includes("/api/runs/r1/cases"))
      return { status: 200, body: { items: [{ id: "c2", idx: 1, prompt: CASE.prompt, status: "done", verdict: "pass", criteria: { correctness: "pass" }, target_latency_ms: 3900, error: null }], total: 1, page: 1, page_size: 50 } };
    if (url.endsWith("/api/runs/r1/logs")) return { status: 200, body: [{ id: "l1", ts: "2026-12-11T10:00:00Z", level: "warning", message: "Case 3: judge output unparseable" }] };
    if (url.endsWith("/api/evaluations/criteria")) return { status: 200, body: CRITERIA };
    if (url.endsWith("/api/models/status")) return { status: 200, body: { reachable: true, models: [], url: "", version: "x", error: null, checked_at: "" } };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
  return { calls, set: (r: typeof RUN) => (current = r) };
}

describe("run page", () => {
  it("summarises results with an interval and links counts to cases", async () => {
    setup();
    const router = renderAt("/app/runs/r1");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("QA check");
    expect(await screen.findByText(/95% CI 35\.4%–87\.9%, n = 9/)).toBeInTheDocument();
    expect(screen.getByText(/haven't been checked against human labels/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /fail\s*3/i }));
    expect(router.state.location.search).toContain("tab=cases");
    expect(router.state.location.search).toContain("verdict=fail");
  });

  it("opens the inspector with evidence and an empty, independent human verdict", async () => {
    setup();
    const router = renderAt("/app/runs/r1?tab=cases");
    await userEvent.click(await screen.findByRole("button", { name: CASE.prompt }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("A hexagon has 6 sides.")).toBeInTheDocument();
    expect(within(sheet).getByText("Matches the reference.")).toBeInTheDocument();
    expect(within(sheet).getByText(/self-reported confidence 0\.90/)).toBeInTheDocument();
    expect(within(sheet).getByText(/token probability 0\.73/)).toBeInTheDocument();
    expect(within(sheet).getByText(/never copied from the judge/)).toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    expect(router.state.location.search).toContain("case=c3");
  });

  it("shows a reasoning model's hidden thinking separately and flags the token limit", async () => {
    const thinker = {
      ...CASE,
      verdict: "error" as const,
      target_output: null,
      error: "The model used all 64 output tokens on its hidden reasoning before writing an answer.",
      judgements: [],
      responses: [{ ...CASE.responses[0], text: "", thinking: "Okay, a hexagon... let me count.", done_reason: "length", request: { ...CASE.responses[0].request, think: true } }],
    };
    mockApi((url) => {
      if (url.includes("/api/runs/r1/cases/c2")) return { status: 200, body: thinker };
      if (url.endsWith("/api/runs/r1")) return { status: 200, body: RUN };
      if (url.includes("/api/runs/r1/cases"))
        return { status: 200, body: { items: [{ id: "c2", idx: 1, prompt: CASE.prompt, status: "error", verdict: "error", criteria: {}, target_latency_ms: 3900, error: thinker.error }], total: 1, page: 1, page_size: 50 } };
      if (url.endsWith("/api/evaluations/criteria")) return { status: 200, body: CRITERIA };
      return workspaceDefaults(url) ?? { status: 200, body: [] };
    });
    renderAt("/app/runs/r1?tab=cases&case=c2");
    const sheet = await screen.findByRole("dialog");
    expect(await within(sheet).findByText(/on its hidden reasoning/)).toBeInTheDocument();
    expect(within(sheet).getAllByText("hit token limit").length).toBeGreaterThan(0);
    const toggle = within(sheet).getByRole("button", { name: /hidden reasoning/i });
    expect(within(sheet).queryByText("Okay, a hexagon... let me count.")).toBeNull();
    await userEvent.click(toggle);
    expect(within(sheet).getByText("Okay, a hexagon... let me count.")).toBeInTheDocument();
  });

  it("explains judge format failures and labels confidence as uncalibrated", async () => {
    setup();
    renderAt("/app/runs/r1?tab=judge");
    expect(await screen.findByText("Unparseable")).toBeInTheDocument();
    expect(screen.getByText("Not a calibrated probability.", { exact: false })).toBeInTheDocument();
  });

  it("shows logs", async () => {
    setup();
    renderAt("/app/runs/r1?tab=logs");
    expect(await screen.findByText("Case 3: judge output unparseable")).toBeInTheDocument();
  });

  it("updates progress live from WebSocket events", async () => {
    const running = { ...RUN, status: "running" as const, phase: "target" as const, done_cases: 2, counts: { ...RUN.counts, pass: 2, fail: 0, indeterminate: 0, pending: 8 } };
    const api = setup(running);
    renderAt("/app/runs/r1");
    expect(await screen.findByText(/Phase 1 of 2/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "2 of 10 cases done" })).toBeInTheDocument();
    const next = { ...running, done_cases: 5, counts: { ...running.counts, pass: 5, pending: 5 } };
    api.set(next);
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));
    act(() => {
      FakeWebSocket.emit({ type: "run.activity", run_id: "r1", case_idx: 5, operation: "Target model (qwen2.5:3b) answering case 6", since: new Date().toISOString() });
      FakeWebSocket.emit({ type: "run.updated", run: next });
    });
    expect(await screen.findByText("Target model (qwen2.5:3b) answering case 6")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole("progressbar", { name: "5 of 10 cases done" }).length).toBeGreaterThan(0));
  });

  it("asks before cancelling and sends the control request", async () => {
    const running = { ...RUN, status: "running" as const, counts: { ...RUN.counts, pending: 4 } };
    const { calls } = setup(running);
    renderAt("/app/runs/r1");
    const header = await screen.findByRole("heading", { level: 1 });
    await userEvent.click(within(header.parentElement!.parentElement!).getByRole("button", { name: /cancel/i }));
    expect(await screen.findByRole("dialog", { name: /cancel this run/i })).toBeInTheDocument();
    expect(calls.some((c) => c.includes("/control"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cancel run" }));
    await waitFor(() => expect(calls.some((c) => c === "POST /api/runs/r1/control")).toBe(true));
  });
});
