import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RUN } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const ROW = { id: "e1", name: "QA check", description: "", tags: ["smoke"], created_at: "2026-12-11T10:00:00Z", run_count: 1, latest_run: RUN };

describe("evaluations list", () => {
  it("shows a guided empty state", async () => {
    mockApi((url) => (url.includes("/api/evaluations?") ? { status: 200, body: { items: [], total: 0, page: 1, page_size: 20 } } : (workspaceDefaults(url) ?? { status: 404, body: {} })));
    renderAt("/app/evaluations");
    expect(await screen.findByText("No evaluations yet")).toBeInTheDocument();
  });

  it("lists experiments, passes search to the API, and confirms deletes", async () => {
    const calls: string[] = [];
    mockApi((url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/api/evaluations?")) return { status: 200, body: { items: [ROW], total: 1, page: 1, page_size: 20 } };
      if (init?.method === "DELETE") return { status: 204 };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/evaluations");
    const row = (await screen.findByRole("link", { name: "QA check" })).closest("tr")!;
    expect(within(row).getByText("qwen2.5:3b")).toBeInTheDocument();
    expect(within(row).getByText("10/10")).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Search experiments"), "qwen");
    await waitFor(() => expect(calls.some((c) => c.includes("q=qwen"))).toBe(true));

    await userEvent.click(within(row).getByRole("button", { name: /actions for qa check/i }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /delete/i }));
    expect(await screen.findByRole("dialog", { name: /delete "qa check"/i })).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith("DELETE"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Delete experiment" }));
    await waitFor(() => expect(calls).toContain("DELETE /api/evaluations/e1"));
  });
});

describe("execution drawer", () => {
  it("appears only while runs are active", async () => {
    const active = { ...RUN, status: "running" as const, done_cases: 3, counts: { ...RUN.counts, pending: 7 } };
    mockApi((url) => {
      if (url.endsWith("/api/runs/active")) return { status: 200, body: [active] };
      if (url.endsWith("/api/models/status")) return { status: 200, body: { reachable: true, models: [], url: "", version: "x", error: null, checked_at: "" } };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/settings");
    const drawer = await screen.findByRole("region", { name: "Active runs" });
    expect(within(drawer).getByText("3 done · 7 remaining")).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: /pause/i })).toBeInTheDocument();
  });
});
