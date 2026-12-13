import { describe, expect, it } from "vitest";
import { deriveSystemState } from "@/lib/systemState";
import type { AppSettings, OllamaStatus } from "@/lib/types";

const base: OllamaStatus = { reachable: true, url: "http://x", version: "0.13.0", models: [], error: null, checked_at: "" };
const model = (name: string) => ({ name, digest: null, size_bytes: null, modified_at: null, family: null, parameter_size: null, quantization: null });
const settings = (p: Partial<AppSettings> = {}): AppSettings => ({
  theme: "system",
  reduced_motion: false,
  render_3d: "high",
  default_target_model: null,
  default_judge_model: null,
  ...p,
});

describe("deriveSystemState", () => {
  it("marks models disconnected when Ollama is down", () => {
    const s = deriveSystemState({ ...base, reachable: false, error: "down" }, settings());
    expect(s.target?.status).toBe("disconnected");
    expect(s.judge?.detail).toBe("down");
  });

  it("needs attention when no models are installed", () => {
    expect(deriveSystemState(base, settings()).target?.status).toBe("attention");
  });

  it("connected without a default, ready with an installed default", () => {
    const o = { ...base, models: [model("qwen2.5:3b")] };
    expect(deriveSystemState(o, settings()).target?.status).toBe("connected");
    const s = deriveSystemState(o, settings({ default_target_model: "qwen2.5:3b" }));
    expect(s.target?.status).toBe("ready");
    expect(s.judge?.status).toBe("connected");
  });

  it("flags a default model that is no longer installed", () => {
    const o = { ...base, models: [model("llama3.2:1b")] };
    const s = deriveSystemState(o, settings({ default_judge_model: "qwen2.5:3b" }));
    expect(s.judge?.status).toBe("attention");
    expect(s.judge?.detail).toContain("not installed");
  });

  it("never reports activity that doesn't exist yet", () => {
    const s = deriveSystemState({ ...base, models: [model("a")] }, settings());
    for (const id of ["dataset", "engine", "human", "reliability"] as const) expect(s[id]?.status).toBe("idle");
    expect(s.reliability?.detail).toMatch(/Insufficient evidence/);
  });
});
