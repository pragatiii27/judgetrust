import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Demo mode reads VITE_DEMO when the module loads, so set it first and import fresh.
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_DEMO", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SNAP = {
  meta: { recorded_at: "2026-12-13T00:00:00Z", runs: 1, files: 0 },
  api: {
    "/api/auth/me": { status: 200, body: { id: "u", email: "owner@judgetrust.demo", display_name: "R" } },
    "/api/reliability/metrics?judge_model=qwen3:4b": { status: 200, body: { ok: 1 } },
    "/api/settings": { status: 200, body: { theme: "dark", palette: "nebula" } },
    "/api/runs/r1/cases/c2": { status: 200, body: { id: "c2", idx: 1, prev_id: "c1", next_id: "c3" } },
  },
  collections: {
    "/api/runs": [
      { id: "a", experiment_name: "Alpha", target_model: "m1", judge_model: "j" },
      { id: "b", experiment_name: "Beta", target_model: "m2", judge_model: "j" },
    ],
    "/api/runs/r1/cases": [
      { id: "c1", idx: 0, verdict: "pass", prompt: "one", criteria: { correctness: "pass" } },
      { id: "c2", idx: 1, verdict: "fail", prompt: "two", criteria: { correctness: "fail" } },
      { id: "c3", idx: 2, verdict: "fail", prompt: "three", criteria: { correctness: "fail" } },
      { id: "c4", idx: 3, verdict: null, prompt: "four", criteria: {} },
    ],
  },
};

async function load() {
  vi.spyOn(window, "fetch").mockImplementation(async () => new Response(JSON.stringify(SNAP)));
  return import("@/lib/api");
}

describe("read-only demo mode", () => {
  it("answers from the recorded snapshot, matching parameters in any order", async () => {
    const { api } = await load();
    expect(await api.get("/api/reliability/metrics?judge_model=qwen3:4b")).toEqual({ ok: 1 });
    expect(await api.get("/api/reliability/metrics?criterion=&judge_model=qwen3%3A4b")).toEqual({ ok: 1 });
  });

  it("filters and pages recorded lists like the API does", async () => {
    const { api } = await load();
    const runs = await api.get<any>("/api/runs?q=bet&page=1&page_size=25");
    expect(runs.items.map((r: any) => r.id)).toEqual(["b"]);
    const fails = await api.get<any>("/api/runs/r1/cases?verdict=fail&page=1&page_size=50");
    expect(fails.total).toBe(2);
    const pending = await api.get<any>("/api/runs/r1/cases?verdict=pending");
    expect(pending.items.map((r: any) => r.id)).toEqual(["c4"]);
    const byCrit = await api.get<any>("/api/runs/r1/cases?criterion=correctness:pass");
    expect(byCrit.items.map((r: any) => r.id)).toEqual(["c1"]);
    // Opened from the "fail" filter: previous/next stay inside it.
    const c = await api.get<any>("/api/runs/r1/cases/c2?verdict=fail");
    expect([c.prev_id, c.next_id]).toEqual([null, "c3"]);
  });

  it("refuses changes politely and never invents missing pages", async () => {
    const { api, ApiError, href } = await load();
    await expect(api.post("/api/evaluations", {})).rejects.toMatchObject({ code: "demo_read_only", status: 403 });
    await expect(api.get("/api/runs/zzz")).rejects.toBeInstanceOf(ApiError);
    await expect(api.get("/api/runs/zzz")).rejects.toMatchObject({ code: "not_in_demo" });
    // Appearance still changes for the visitor.
    expect(await api.patch("/api/settings", { theme: "light" })).toMatchObject({ theme: "light", palette: "nebula" });
    expect(href("/api/runs/r1/report.html?inline=true")).toBe("/demo/files/api/runs/r1/report.html");
  });
});
