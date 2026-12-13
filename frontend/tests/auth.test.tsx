import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { OLLAMA_DOWN, USER, mockApi, renderAt, workspaceDefaults } from "./utils";

describe("route protection", () => {
  it("redirects to login when not authenticated", async () => {
    mockApi(() => ({ status: 401, body: { error: { code: "not_authenticated", message: "Please log in." } } }));
    const router = renderAt("/app/settings");
    await screen.findByRole("heading", { name: "Log in" });
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe("?next=%2Fapp%2Fsettings");
  });

  it("shows a backend-down message instead of a blank page", async () => {
    mockApi(() => ({ status: 500, body: { error: { code: "internal_error", message: "Unexpected server error." } } }));
    renderAt("/app");
    expect(await screen.findByText("Can't reach the backend")).toBeInTheDocument();
  });
});

describe("login form", () => {
  it("validates before calling the API", async () => {
    const fetch = mockApi(() => ({ status: 401, body: { error: { code: "not_authenticated", message: "x" } } }));
    renderAt("/login");
    await screen.findByRole("heading", { name: "Log in" });
    const calls = fetch.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(fetch.mock.calls.length).toBe(calls);
  });

  it("shows the server error on bad credentials", async () => {
    mockApi((url) =>
      url.endsWith("/login")
        ? { status: 401, body: { error: { code: "invalid_credentials", message: "Incorrect email or password." } } }
        : { status: 401, body: { error: { code: "not_authenticated", message: "x" } } },
    );
    renderAt("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong-pass-1");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
  });

  it("logs in and lands on the overview with real Ollama status", async () => {
    let loggedIn = false;
    mockApi((url) => {
      if (url.endsWith("/api/auth/login")) {
        loggedIn = true;
        return { status: 200, body: USER };
      }
      if (url.endsWith("/api/auth/me"))
        return loggedIn ? { status: 200, body: USER } : { status: 401, body: { error: { code: "x", message: "x" } } };
      if (url.endsWith("/api/models/status")) return { status: 200, body: OLLAMA_DOWN };
      return workspaceDefaults(url) ?? { status: 404, body: {} };
    });
    const router = renderAt("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-9");
    await userEvent.click(screen.getByRole("button", { name: /log in/i }));
    await screen.findByText("Welcome, Ada");
    expect(router.state.location.pathname).toBe("/app");
    await waitFor(() => expect(screen.getAllByText(/Cannot connect to Ollama/).length).toBeGreaterThan(0));
  });
});

describe("signup form", () => {
  it("checks password rules and confirmation", async () => {
    mockApi(() => ({ status: 401, body: { error: { code: "x", message: "x" } } }));
    renderAt("/signup");
    await userEvent.type(await screen.findByLabelText("Name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "lettersonly");
    await userEvent.type(screen.getByLabelText("Confirm password"), "different1");
    await userEvent.click(screen.getByRole("button", { name: /create account/i }));
    expect(screen.getByText("Include at least one letter and one number.")).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
  });
});
