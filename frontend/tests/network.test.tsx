import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { NetworkView } from "@/components/three/NetworkView";
import { NodeInfoCard } from "@/components/three/NodeInfoCard";
import type { NodeId } from "@/components/three/networkModel";
import { MemoryRouter } from "react-router-dom";

function Harness() {
  const [sel, setSel] = useState<NodeId | null>(null);
  return (
    <MemoryRouter>
      <NetworkView
        variant="workspace"
        selectedId={sel}
        onSelect={setSel}
        states={{ target: { status: "disconnected", detail: "Ollama is down" } }}
      />
      {sel && <NodeInfoCard id={sel} onClose={() => setSel(null)} />}
    </MemoryRouter>
  );
}

describe("NetworkView", () => {
  it("falls back to the 2D network when WebGL is unavailable", () => {
    render(<Harness />);
    expect(screen.getByTestId("network-fallback")).toBeInTheDocument();
    expect(screen.queryByTestId("network-canvas")).toBeNull();
  });

  it("exposes node state to assistive tech", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Target Model: Disconnected" })).toBeInTheDocument();
  });

  it("selects a node by click and by keyboard, and shows its explanation", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Judge Model" }));
    expect(screen.getByRole("dialog", { name: "Judge Model details" })).toHaveTextContent(/grades each answer/);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    screen.getByRole("button", { name: "Human Verification" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Human Verification details" })).toHaveTextContent(/without seeing the judge/);
  });
});
