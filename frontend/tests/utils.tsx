import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { routes } from "@/router";

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown };

/** Stubs window.fetch for the backend API inside component tests. */
export function mockApi(handler: Handler) {
  return vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : (input as Request).url;
    const { status, body } = handler(url, init);
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
}

export function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return router;
}

export const USER = {
  id: "u1",
  email: "ada@example.com",
  display_name: "Ada",
  workspace: { id: "w1", name: "Ada's workspace" },
};

export const EMPTY_OVERVIEW = {
  experiments: 0,
  datasets: 0,
  runs_by_status: {},
  cases_by_verdict: {},
  cases_processed: 0,
  recent_runs: [],
};

/** Responses every workspace page needs; tests can override by handling a path first. */
export function workspaceDefaults(url: string): { status: number; body?: unknown } | null {
  if (url.endsWith("/api/auth/me")) return { status: 200, body: USER };
  if (url.endsWith("/api/settings")) return { status: 200, body: { theme: "system", reduced_motion: false, render_3d: "high" } };
  if (url.endsWith("/api/overview")) return { status: 200, body: EMPTY_OVERVIEW };
  if (url.endsWith("/api/demo/seed")) return { status: 200, body: { status: "idle", lines: [], started_at: null, finished_at: null } };
  if (url.endsWith("/api/runs/active")) return { status: 200, body: [] };
  if (url.includes("/api/runs?")) return { status: 200, body: { items: [], total: 0, page: 1, page_size: 25 } };
  if (url.endsWith("/api/datasets")) return { status: 200, body: [] };
  if (url.endsWith("/api/evaluations/criteria")) return { status: 200, body: [] };
  return null;
}

export const OLLAMA_DOWN = {
  reachable: false,
  url: "http://127.0.0.1:11434",
  version: null,
  models: [],
  error: "Cannot connect to Ollama. Is it installed and running? Start it with `ollama serve`.",
  checked_at: "2026-12-11T10:00:00Z",
};
