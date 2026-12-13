import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderAt } from "./utils";

describe("Sign-up turned off on a server", () => {
  const closed = (url: string) =>
    url.endsWith("/api/auth/config")
      ? { status: 200, body: { signup: false } }
      : url.endsWith("/api/auth/me")
        ? { status: 401, body: { error: { code: "not_authenticated", message: "Please log in." } } }
        : { status: 404, body: {} };

  it("hides the sign-up form and says who to ask", async () => {
    mockApi(closed);
    renderAt("/signup");
    expect(await screen.findByRole("heading", { name: "Sign-up is closed" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
  });

  it("drops the 'Create one' link on the login page", async () => {
    mockApi(closed);
    renderAt("/login");
    expect(await screen.findByText(/Ask the admin of this server/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create one" })).not.toBeInTheDocument();
  });
});
