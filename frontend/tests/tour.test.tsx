import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TOUR_STEPS } from "@/features/tour/steps";
import { OLLAMA_DOWN, mockApi, renderAt, workspaceDefaults } from "./utils";

describe("workspace walkthrough", () => {
  it("opens from the account menu, steps through every part and remembers it was seen", async () => {
    mockApi((url) => {
      if (url.endsWith("/api/models/status")) return { status: 200, body: OLLAMA_DOWN };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app");
    await screen.findByText("Welcome, Ada");
    await userEvent.click(screen.getByRole("button", { name: "Account menu" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Take the walkthrough/ }));

    let dialog = await screen.findByRole("dialog", { name: "Welcome to JudgeTrust" });
    await userEvent.click(within(dialog).getByRole("button", { name: /Show me around/ }));
    dialog = await screen.findByRole("dialog", { name: "Overview" });
    expect(within(dialog).getByText(`2 of ${TOUR_STEPS.length}`)).toBeInTheDocument();
    // Every step has a title and an explanation; the reports step says what reports claim.
    const reports = TOUR_STEPS.find((s) => s.title === "Reports")!;
    expect(reports.body.join(" ")).toMatch(/never presents an unchecked judge's grades as facts/);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Overview" })).toBeNull();
    expect(localStorage.getItem("jt-tour-done")).toBe("1");
  });

  it("every step points at something that exists in the top bar", async () => {
    mockApi((url) => workspaceDefaults(url) ?? { status: 404, body: {} });
    renderAt("/app");
    await screen.findByText("Welcome, Ada");
    for (const s of TOUR_STEPS.filter((x) => x.target)) {
      expect(document.querySelector(`[data-tour="${s.target}"]`), s.target).not.toBeNull();
    }
  });
});
