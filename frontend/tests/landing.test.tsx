import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, renderAt } from "./utils";

const loggedOut = () => mockApi(() => ({ status: 401, body: { error: { code: "not_authenticated", message: "x" } } }));

describe("landing page", () => {
  it("shows the headline and working CTAs", async () => {
    loggedOut();
    renderAt("/");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Evaluate AI.Evaluate the Evaluator.");
    expect(screen.getAllByRole("link", { name: /get started/i })[0]).toHaveAttribute("href", "/signup");
    expect(screen.getByRole("link", { name: "Explore Platform" })).toHaveAttribute("href", "#how");
  });

  it("explains a node when clicked in the product preview", async () => {
    loggedOut();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    const [preview] = screen.getAllByTestId("network-fallback");
    await userEvent.click(within(preview).getByRole("button", { name: /^Human Verification/ }));
    expect(screen.getByRole("dialog", { name: "Human Verification details" })).toBeInTheDocument();
  });

  it("shows the hero light (2D here: jsdom has no WebGL)", async () => {
    loggedOut();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByTestId("hero-light")).toHaveAttribute("data-mode", "2d");
  });

  it("lifts a pipeline layer and explains it", async () => {
    loggedOut();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Human label" }));
    expect(screen.getByText(/Never copied from the judge/)).toBeInTheDocument();
  });

  it("the blind-label example hides the judge until you pick", async () => {
    loggedOut();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("tab", { name: /Check a sample yourself/ }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("example data")).toBeInTheDocument();
    expect(await within(panel).findByText(/hidden until you submit/)).toBeInTheDocument();
    expect(within(panel).queryByText(/The judge said/)).toBeNull();
    await userEvent.click(within(panel).getByRole("button", { name: "Fail" }));
    expect(within(panel).getByText(/A false pass/)).toBeInTheDocument();
  });

  it("labels the product preview as example data and switches stages", async () => {
    loggedOut();
    renderAt("/");
    expect(await screen.findByText("example states · not live data")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Needs review" }));
    expect(screen.getByRole("tab", { name: "Needs review" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("button", { name: "Human Verification: Needs attention" }).length).toBe(1);
  });

  it("has all nine sections and no invented social proof", async () => {
    loggedOut();
    renderAt("/");
    await screen.findByRole("heading", { level: 1 });
    for (const id of ["problem", "how", "capabilities", "reliability", "workflow", "preview", "local"])
      expect(document.getElementById(id)).not.toBeNull();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/testimonial|trusted by|customers/i);
  });
});
