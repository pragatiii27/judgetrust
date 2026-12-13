import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { useWorkspaceStore } from "@/stores/workspace";
import { mockApi, renderAt, workspaceDefaults } from "./utils";

const OWNER_TEAM = {
  workspace: { id: "w1", name: "Ada's workspace" },
  role: "owner",
  owner: { id: "u1", email: "ada@example.com", display_name: "Ada" },
  members: [] as object[],
};

afterEach(() => useWorkspaceStore.getState().setActive(null));

describe("Team labelling and the activity log", () => {
  it("adds a labeller and shows the activity log", async () => {
    const posts: unknown[] = [];
    let team = OWNER_TEAM;
    mockApi((url, init) => {
      if (url.endsWith("/api/team") ) return { status: 200, body: team };
      if (url.endsWith("/api/team/members") && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        team = { ...OWNER_TEAM, members: [{ id: "u2", email: "bea@example.com", display_name: "Bea", member_id: "m1", role: "labeller", added_at: "2026-12-13T08:00:00Z" }] };
        return { status: 201, body: team };
      }
      if (url.endsWith("/api/team/memberships")) return { status: 200, body: [] };
      if (url.includes("/api/audit")) {
        return {
          status: 200,
          body: {
            items: [{ id: "e1", at: "2026-12-13T08:00:00Z", user_email: "ada@example.com", action: "member.add", action_label: "Added a labeller", target_type: "user", target_id: "u2", summary: "Added bea@example.com as a labeller", via: "web" }],
            has_more: false,
          },
        };
      }
      if (url.endsWith("/api/tokens")) return { status: 200, body: [] };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app/settings");
    await userEvent.type(await screen.findByLabelText("Their account email"), "bea@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Add labeller" }));
    expect(await screen.findByRole("button", { name: "Remove Bea" })).toBeInTheDocument();
    expect(posts).toEqual([{ email: "bea@example.com" }]);
    const table = await screen.findByRole("table", { name: "Activity, newest first" });
    expect(within(table).getByText("Added bea@example.com as a labeller")).toBeInTheDocument();
  });

  it("sends the workspace with every call while labelling elsewhere, and says so", async () => {
    useWorkspaceStore.getState().setActive({ id: "w9", name: "Ada's workspace" });
    const seen: (string | null)[] = [];
    mockApi((url, init) => {
      seen.push(new Headers(init?.headers).get("X-JudgeTrust-Workspace"));
      if (url.endsWith("/api/team"))
        return { status: 200, body: { ...OWNER_TEAM, workspace: { id: "w9", name: "Ada's workspace" }, role: "labeller" } };
      if (url.endsWith("/api/team/memberships"))
        return { status: 200, body: [{ workspace_id: "w9", name: "Ada's workspace", owner: "Ada", role: "labeller" }] };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    renderAt("/app");
    expect(await screen.findByText(/You're a labeller in/)).toBeInTheDocument();
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.every((h) => h === "w9")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Back to your workspace" }));
    await waitFor(() => expect(useWorkspaceStore.getState().active).toBeNull());
  });
});
