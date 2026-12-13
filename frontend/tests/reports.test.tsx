import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RUN } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const run = (over: object) => ({ ...RUN, status: "completed", ...over });

describe("reports page", () => {
  it("lists a report for every finished run, one per comparison", async () => {
    const items = [
      run({ id: "e1", experiment_name: "QA run", description: "What this run checks." }),
      run({ id: "s1", kind: "security", experiment_name: "Attacks" }),
      run({ id: "c1", kind: "comparison", experiment_id: "x1", experiment_name: "Two models" }),
      run({ id: "c2", kind: "comparison", experiment_id: "x1", experiment_name: "Two models" }),
      run({ id: "a1", kind: "adaptive", experiment_id: "ad1", experiment_name: "Study" }),
      run({ id: "r1", status: "running", experiment_name: "Still going" }),
    ];
    mockApi((url) => {
      if (url.includes("/api/runs?")) return { status: 200, body: { items, total: items.length, page: 1, page_size: 25 } };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/reports");
    expect(await screen.findByRole("heading", { level: 1, name: "Reports" })).toBeInTheDocument();
    const cards = await screen.findAllByRole("article");
    expect(cards).toHaveLength(4); // running run left out, comparison shown once
    expect(screen.getByText("What this run checks.")).toBeInTheDocument();
    const open = (name: string) => screen.getByRole("link", { name: `Open report for ${name} (new tab)` });
    expect(open("QA run")).toHaveAttribute("href", "/api/runs/e1/report.html?inline=true");
    expect(open("Attacks")).toHaveAttribute("href", "/api/security/runs/s1/report.html?inline=true");
    expect(open("Two models")).toHaveAttribute("href", "/api/comparisons/x1/report.html?inline=true");
    const study = cards.find((c) => within(c).queryByText("Adaptive study"))!;
    expect(within(study).getByRole("link", { name: "Open results for Study" })).toHaveAttribute("href", "/app/adaptive/ad1");
  });
});
