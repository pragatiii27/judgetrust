import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { OLLAMA_DOWN, mockApi, renderAt, workspaceDefaults } from "./utils";

describe("add example data", () => {
  it("starts seeding from the Overview and shows its progress", async () => {
    let started = false;
    const spy = mockApi((url, init) => {
      if (url.endsWith("/api/demo/seed")) {
        if (init?.method === "POST") started = true;
        return {
          status: started && init?.method === "POST" ? 202 : 200,
          body: started
            ? { status: "running", lines: ["Starting. This uses your own Ollama models, so every result is real."], started_at: "x", finished_at: null }
            : { status: "idle", lines: [], started_at: null, finished_at: null },
        };
      }
      if (url.endsWith("/api/models/status")) return { status: 200, body: OLLAMA_DOWN };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app");
    await userEvent.click(await screen.findByRole("button", { name: /Add example data/ }));
    expect(await screen.findByText("Adding example data…")).toBeInTheDocument();
    expect(screen.getByText(/every result is real/)).toBeInTheDocument();
    expect(spy.mock.calls.some(([u, i]) => String(u).endsWith("/api/demo/seed") && i?.method === "POST")).toBe(true);
  });
});
