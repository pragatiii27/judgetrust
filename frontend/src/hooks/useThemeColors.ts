import { useEffect, useState } from "react";

export interface ThemeColors {
  bg: string;
  surface: string;
  fg: string;
  fgMuted: string;
  accent: string;
  success: string;
  warning: string;
  error: string;
  cyan: string;
  border: string;
  isDark: boolean;
}

function read(): ThemeColors {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    bg: v("--bg", "#111318"),
    surface: v("--surface", "#191c24"),
    fg: v("--fg", "#e8eaf0"),
    fgMuted: v("--fg-muted", "#9aa1b2"),
    accent: v("--accent", "#7162e8"),
    success: v("--success", "#34b985"),
    warning: v("--warning", "#e5a84b"),
    error: v("--error", "#e36d78"),
    cyan: v("--cyan", "#3cc8e0"),
    border: v("--border", "#2c313d"),
    isDark: document.documentElement.classList.contains("dark"),
  };
}

/** Resolved CSS theme colors, updated whenever the <html> class changes. */
export function useThemeColors(): ThemeColors {
  const [colors, setColors] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setColors(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return colors;
}
