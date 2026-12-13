import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CRITERIA, MODELS_UP, QA_DATASET } from "./fixtures";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

function setup(preflight: object, created: { ok: boolean } = { ok: true }) {
  const calls: { url: string; body?: unknown }[] = [];
  mockApi((url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/api/models/status")) return { status: 200, body: MODELS_UP };
    if (url.endsWith("/api/datasets")) return { status: 200, body: [QA_DATASET] };
    if (url.endsWith("/api/evaluations/criteria")) return { status: 200, body: CRITERIA };
    if (url.includes("/api/datasets/versions/")) return { status: 200, body: { items: [], total: 10 } };
    if (url.endsWith("/api/evaluations/preflight")) return { status: 200, body: preflight };
    if (url.endsWith("/api/evaluations") && init?.method === "POST")
      return created.ok ? { status: 201, body: { id: "r9" } } : { status: 422, body: { error: { code: "preflight_failed", message: "Preflight checks failed.", details: [] } } };
    if (url.includes("/api/runs/r9")) return { status: 404, body: { error: { code: "not_found", message: "x" } } };
    return workspaceDefaults(url) ?? { status: 404, body: {} };
  });
  return calls;
}

async function walkToCriteria() {
  await userEvent.type(await screen.findByLabelText("Name"), "My eval");
  await userEvent.click(screen.getByRole("button", { name: /next/i }));
  await userEvent.click(await screen.findByRole("radio", { name: /qwen2\.5:3b/ }));
  await userEvent.click(screen.getByRole("button", { name: /next/i }));
  await userEvent.click(await screen.findByRole("radio", { name: /llama3\.2:1b/ }));
  await userEvent.click(screen.getByRole("button", { name: /next/i }));
  await userEvent.click(await screen.findByRole("radio", { name: /Question answering/ }));
  await userEvent.click(screen.getByRole("button", { name: /next/i }));
}

describe("new evaluation wizard", () => {
  it("won't advance without required input", async () => {
    setup({ ok: true, checks: [] });
    renderAt("/app/evaluations/new");
    const next = await screen.findByRole("button", { name: /next/i });
    expect(next).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Name"), "x");
    expect(next).toBeEnabled();
  });

  it("disables criteria the dataset can't support and explains why", async () => {
    setup({ ok: true, checks: [] });
    renderAt("/app/evaluations/new");
    await walkToCriteria();
    const faith = screen.getByRole("checkbox", { name: /Faithfulness/ });
    expect(faith).toBeDisabled();
    expect(screen.getByText(/Needs a mapped “context” column/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Correctness/ })).toBeEnabled();
  });

  it("only allows starting when preflight passes, and sends the full config", async () => {
    const calls = setup({
      ok: false,
      checks: [{ id: "target", label: "Target model", status: "fail", message: "'qwen2.5:3b' is not installed." }],
      case_count: null,
      model_calls: null,
    });
    renderAt("/app/evaluations/new");
    await walkToCriteria();
    await userEvent.click(screen.getByRole("checkbox", { name: /Correctness/ }));
    await userEvent.click(screen.getByRole("button", { name: /next/i })); // settings
    await userEvent.click(screen.getByRole("button", { name: /next/i })); // preflight
    const list = await screen.findByRole("list", { name: "Preflight checks" });
    expect(within(list).getByText(/not installed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start evaluation/i })).toBeDisabled();
    const pf = calls.find((c) => c.url.endsWith("/preflight"))!.body as Record<string, unknown>;
    expect(pf).toMatchObject({ name: "My eval", target_model: "qwen2.5:3b", judge_model: "llama3.2:1b", dataset_version_id: "v1", criteria: ["correctness"] });
  });

  it("starts the run when preflight is ok", async () => {
    const calls = setup({ ok: true, checks: [{ id: "ollama", label: "Ollama", status: "ok", message: "Connected." }], case_count: 10, model_calls: 20 });
    renderAt("/app/evaluations/new");
    await walkToCriteria();
    await userEvent.click(screen.getByRole("checkbox", { name: /Relevance/ }));
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    const start = await screen.findByRole("button", { name: /start evaluation/i });
    await waitFor(() => expect(start).toBeEnabled());
    expect(screen.getByText(/about/)).toHaveTextContent("20");
    await userEvent.click(start);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/api/evaluations") && c.body)).toBe(true));
  });

  it("keeps advanced settings collapsed and shows batch size as fixed", async () => {
    setup({ ok: true, checks: [] });
    renderAt("/app/evaluations/new");
    await walkToCriteria();
    await userEvent.click(screen.getByRole("checkbox", { name: /Relevance/ }));
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(screen.queryByLabelText("Retries per call")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /advanced model and execution settings/i }));
    expect(screen.getByLabelText("Batch size")).toBeDisabled();
    // Thinking defaults to off for both models (reasoning models otherwise burn the token budget).
    expect(screen.getAllByLabelText("Thinking mode").map((el) => (el as HTMLSelectElement).value)).toEqual(["off", "off"]);
  });
});
