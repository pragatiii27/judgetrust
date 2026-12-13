import { describe, expect, it } from "vitest";
import { applyTheme, resolveTheme, useThemeStore } from "@/stores/theme";

describe("theme", () => {
  it("resolves system theme from OS preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("applies the dark class and reduced motion", () => {
    applyTheme("dark", true);
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).toHaveClass("reduce-motion");
    applyTheme("light", false);
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("persists the choice to localStorage", () => {
    useThemeStore.getState().setTheme("dark");
    expect(JSON.parse(localStorage.getItem("jt-theme")!).state.theme).toBe("dark");
  });
});

describe("colour palettes", () => {
  it("applies the palette to <html> and defaults to nebula", () => {
    applyTheme("dark", false);
    expect(document.documentElement.dataset.palette).toBe("nebula");
    applyTheme("dark", false, "aurora");
    expect(document.documentElement.dataset.palette).toBe("aurora");
  });

  it("remembers the chosen palette", () => {
    useThemeStore.getState().setPalette("gold");
    expect(JSON.parse(localStorage.getItem("jt-theme")!).state.palette).toBe("gold");
  });
});
