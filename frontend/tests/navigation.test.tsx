import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { NAV_ITEMS } from "@/lib/nav";
import { OLLAMA_DOWN, mockApi, renderAt, workspaceDefaults } from "./utils";

function authed() {
  mockApi((url) => {
    if (url.endsWith("/api/models/status")) return { status: 200, body: OLLAMA_DOWN };
    if (url.includes("/api/evaluations?")) return { status: 200, body: { items: [], total: 0, page: 1, page_size: 20 } };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
}

describe("workspace navigation", () => {
  it("every sidebar link resolves to a real page (no 404s)", async () => {
    authed();
    const router = renderAt("/app");
    await screen.findByText("Welcome, Ada");
    for (const item of NAV_ITEMS) {
      await router.navigate(item.to);
      const title = item.to === "/app" ? "Welcome, Ada" : item.label;
      const main = screen.getByRole("main");
      expect(await within(main).findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
      expect(within(screen.getByRole("main")).queryByText("Page not found")).toBeNull();
    }
  });

  it("opens the command palette with Ctrl+K and navigates", async () => {
    authed();
    const router = renderAt("/app");
    await screen.findByText("Welcome, Ada");
    await userEvent.keyboard("{Control>}k{/Control}");
    const input = await screen.findByPlaceholderText("Type a command or page…");
    await userEvent.type(input, "Settings");
    await userEvent.keyboard("{Enter}");
    expect(router.state.location.pathname).toBe("/app/settings");
  });

  it("overview shows the system network driven by real Ollama state", async () => {
    authed();
    renderAt("/app");
    await screen.findByText("Welcome, Ada");
    expect(await screen.findByRole("button", { name: "Target Model: Disconnected" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Evaluation Engine: Idle" })).toBeInTheDocument();
  });

  it("unknown app routes show a not-found page inside the shell", async () => {
    authed();
    renderAt("/app/does-not-exist");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
    expect(screen.getAllByRole("navigation", { name: "Main navigation" }).length).toBeGreaterThan(0);
  });
});
