import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { GateCard } from "@/features/evaluations/run/GateCard";
import type { RunDetail } from "@/lib/types";
import { mockApi } from "./utils";

const GATE = {
  passed: false,
  baseline: { id: "b1", name: "Nightly", run_number: 3 },
  checks: [
    { id: "finished", label: "Run finished", status: "pass", message: "The run completed." },
    { id: "regression", label: "No regression", status: "fail", message: "Pass rate fell from 90% to 60%." },
  ],
};

describe("Quality gate card", () => {
  it("shows the checks and marks the run as a baseline", async () => {
    const puts: unknown[] = [];
    mockApi((url, init) => {
      if (url.includes("/gate")) return { status: 200, body: GATE };
      if (url.endsWith("/baseline")) {
        puts.push(JSON.parse(String(init?.body)));
        return { status: 200, body: { is_baseline: true } };
      }
      return { status: 404 };
    });
    const run = { id: "r1", status: "completed", is_baseline: false } as unknown as RunDetail;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GateCard run={run} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Fails")).toBeInTheDocument();
    expect(screen.getByText("Pass rate fell from 90% to 60%.")).toBeInTheDocument();
    expect(screen.getByText("Compared to baseline: Nightly #3.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Set as baseline" }));
    expect(puts).toEqual([{ is_baseline: true }]);
  });

  it("stays hidden until the run has completed", () => {
    mockApi(() => ({ status: 404 }));
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <GateCard run={{ id: "r1", status: "running", is_baseline: false } as unknown as RunDetail} />
      </QueryClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
