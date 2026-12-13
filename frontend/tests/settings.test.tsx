import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

describe("API tokens", () => {
  it("creates a token, shows it once, and lists it without the secret", async () => {
    let tokens: object[] = [];
    const posts: unknown[] = [];
    mockApi((url, init) => {
      if (url.endsWith("/api/tokens") && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        const t = { id: "t1", name: "CI", prefix: "jt_abc1234", created_at: "2026-12-13T00:00:00Z", expires_at: null, last_used_at: null };
        tokens = [t];
        return { status: 201, body: { ...t, token: "jt_abc1234-the-whole-secret" } };
      }
      if (url.endsWith("/api/tokens")) return { status: 200, body: tokens };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/settings");
    expect(await screen.findByText("No tokens yet.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Expires"), "never");
    await userEvent.click(screen.getByRole("button", { name: "Create token" }));
    expect(await screen.findByText("jt_abc1234-the-whole-secret")).toBeInTheDocument();
    expect(screen.getByText(/won't be shown again/)).toBeInTheDocument();
    expect(posts[0]).toEqual({ name: "CI", expires_in_days: null });
    expect(await screen.findByRole("button", { name: "Revoke CI" })).toBeInTheDocument();
    expect(screen.getByText("jt_abc1234…")).toBeInTheDocument();
  });
});
