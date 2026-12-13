import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const V1 = { id: "v1", version: 1, checksum_sha256: "a".repeat(64), source_filename: "qa.csv", source_format: "csv", column_mapping: {}, columns: ["prompt", "expected"], row_count: 2, fields: ["prompt", "expected"], created_at: "2026-12-13T00:00:00Z" };
const DS = { id: "d1", name: "QA", description: "", task_type: "general", is_sample: false, created_at: "2026-12-13T00:00:00Z", latest: V1, runs_using: 1, versions: [V1] };

describe("Dataset editor", () => {
  it("edits, adds and removes rows, then saves a new version", async () => {
    let body: any = null;
    mockApi((url, init) => {
      if (url.endsWith("/api/datasets/d1") && init?.method === "PUT") {
        body = JSON.parse(String(init.body));
        return { status: 200, body: { ...DS, latest: { ...V1, id: "v2", version: 2 } } };
      }
      if (url.endsWith("/api/datasets/d1")) return { status: 200, body: DS };
      if (url.includes("/api/datasets/versions/v1/items"))
        return {
          status: 200,
          body: {
            items: [
              { id: "i1", idx: 0, prompt: "Capital of France?", expected: "Paris", context: null, metadata: {} },
              { id: "i2", idx: 1, prompt: "2 + 2?", expected: "4", context: null, metadata: { topic: "math" } },
            ],
            total: 2,
          },
        };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/datasets/d1/edit");
    const row1 = await screen.findByRole("listitem", { name: "Row 1" });
    const expected = row1.querySelectorAll("textarea")[1];
    await userEvent.clear(expected);
    await userEvent.type(expected, "Paris, France");
    await userEvent.click(screen.getByRole("button", { name: "Remove row 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Add row" }));
    const row2 = await screen.findByRole("listitem", { name: "Row 2" });
    await userEvent.type(row2.querySelectorAll("textarea")[0], "Largest planet?");
    expect(screen.getByText("2 rows · 1 edited · 1 added · 1 removed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save as version 2" }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body.base_version_id).toBe("v1");
    expect(body.rows).toEqual([
      { prompt: "Capital of France?", expected: "Paris, France", context: null, metadata: {} },
      { prompt: "Largest planet?", expected: null, context: null, metadata: {} },
    ]);
  });
});
