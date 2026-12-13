import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ComparisonResults } from "@/lib/comparison";
import { METRICS, RUN } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const MODELS = ["qwen2.5:1.5b", "llama3.2:1b", "qwen2.5:3b"].map((name) => ({
  name,
  digest: `sha256:${name}`,
  size_bytes: 1e9,
  modified_at: null,
  family: "x",
  parameter_size: "1B",
  quantization: "Q4_K_M",
}));

const RESULTS: ComparisonResults = {
  id: "e1",
  name: "Small models",
  description: "",
  created_at: "2026-12-12T09:00:00Z",
  status: "completed",
  judge_model: "qwen2.5:3b",
  dataset: { name: "Sample · Question answering", version: 1 },
  criteria: ["correctness"],
  models: [
    { run: { ...RUN, id: "r1", target_model: "qwen2.5:1.5b" }, model: "qwen2.5:1.5b", digest: null, parameter_size: "1.5B", quantization: "Q4_K_M", family: "qwen2", metrics: { ...METRICS, case_pass_rate: 0.9, case_pass_rate_ci95: [0.6, 0.98] } },
    { run: { ...RUN, id: "r2", target_model: "llama3.2:1b" }, model: "llama3.2:1b", digest: null, parameter_size: "1.2B", quantization: "Q8_0", family: "llama", metrics: { ...METRICS, case_pass_rate: 0.4, case_pass_rate_ci95: [0.17, 0.69] } },
  ],
  pairs: [{ a: "qwen2.5:1.5b", b: "llama3.2:1b", n: 10, both_pass: 4, both_fail: 1, only_a_passed: 5, only_b_passed: 0, mcnemar_p: 0.0625, verdict: "no_clear_difference", difference: 0.5 }],
  fairness: [
    { status: "ok", label: "Same judge", message: "Every model was graded by the same judge build." },
    { status: "warn", label: "Small sample", message: "Fewer than 30 decided cases for qwen2.5:1.5b, llama3.2:1b." },
  ],
  judge_reliability: { checked: false },
};

function setup() {
  const calls: { url: string; body: unknown }[] = [];
  mockApi((url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body as string) : null });
    if (url.endsWith("/api/models/status")) return { status: 200, body: { reachable: true, models: MODELS, url: "", version: "0.13", error: null, checked_at: "" } };
    if (url.endsWith("/api/comparisons/preflight"))
      return { status: 200, body: { ok: true, checks: [{ id: "ollama", label: "Ollama", status: "ok", message: "Connected." }], case_count: 10, model_calls: 40 } };
    if (url.endsWith("/api/comparisons") && init?.method === "POST") return { status: 201, body: { id: "e1" } };
    if (url.endsWith("/api/comparisons")) return { status: 200, body: [] };
    if (url.endsWith("/api/comparisons/e1")) return { status: 200, body: RESULTS };
    if (url.endsWith("/api/datasets"))
      return {
        status: 200,
        body: [{ id: "d1", name: "Sample · Question answering", description: "", task_type: "qa", is_sample: true, created_at: "", runs_using: 0, latest: { id: "v1", version: 1, row_count: 10, checksum_sha256: "x", fields: ["prompt", "expected"], created_at: "", source_filename: null, column_mapping: {} } }],
      };
    if (url.endsWith("/api/evaluations/criteria"))
      return { status: 200, body: [{ id: "correctness", name: "Correctness", description: "Right answer?", requires_all: ["expected"], requires_any: [] }] };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
  return calls;
}

describe("Model comparison", () => {
  it("needs two models before it will run checks, then sends one config for all of them", async () => {
    const calls = setup();
    renderAt("/app/comparison/new");
    await userEvent.type(await screen.findByLabelText("Name"), "Small models");
    const group = await screen.findByRole("group", { name: "Models to compare" });
    await userEvent.click(within(group).getByLabelText(/qwen2.5:1.5b/));
    expect(screen.getByText("Pick at least two models to compare.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /run checks/i })).toBeDisabled();
    await userEvent.click(within(group).getByLabelText(/llama3.2:1b/));
    await userEvent.selectOptions(screen.getByLabelText("Judge model"), "qwen2.5:3b");
    await userEvent.click(screen.getByRole("radio", { name: /Question answering/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Correctness/ }));
    await userEvent.click(screen.getByRole("button", { name: /run checks/i }));
    expect(await screen.findByText(/about/)).toHaveTextContent("40 model calls");
    const pf = calls.find((c) => c.url.endsWith("/preflight"))!.body as Record<string, unknown>;
    expect(pf).toMatchObject({ target_models: ["qwen2.5:1.5b", "llama3.2:1b"], judge_model: "qwen2.5:3b", criteria: ["correctness"], target: { temperature: 0, seed: 42 } });
    expect(pf).not.toHaveProperty("target_model");
    await userEvent.click(screen.getByRole("button", { name: /start comparison/i }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/api/comparisons") && c.body)).toBe(true));
  });

  it("shows fairness, paired results and an honest 'no clear difference'", async () => {
    setup();
    renderAt("/app/comparison/e1");
    expect(await screen.findByRole("heading", { name: "Small models", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Small sample")).toBeInTheDocument();
    expect(screen.getByText("No clear difference")).toBeInTheDocument();
    expect(screen.getByText(/only big gaps can be detected/)).toBeInTheDocument();
    expect(screen.getByText("90.0%")).toBeInTheDocument();
    expect(screen.getByText(/hasn't been checked against your labels/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /report \(.md\)/i })).toHaveAttribute("href", "/api/comparisons/e1/report.md");
  });

  it("lists comparisons with an empty state", async () => {
    setup();
    renderAt("/app/comparison");
    expect(await screen.findByText("No comparisons yet")).toBeInTheDocument();
  });
});
