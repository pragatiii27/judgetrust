import { useCallback, useEffect } from "react";
import { api } from "@/lib/api";
import { useAppSettings, useMe } from "@/lib/queries";
import type { PaletteId } from "@/lib/palettes";
import type { ThemeChoice } from "@/lib/types";
import { applyTheme, useThemeStore } from "@/stores/theme";

/** Keeps <html> classes in sync with the theme store, follows OS changes in
 *  "system" mode, and pulls the saved theme from the backend after login. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useThemeStore((s) => s.theme);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const palette = useThemeStore((s) => s.palette);
  const { data: user } = useMe();
  const { data: settings } = useAppSettings(!!user);

  useEffect(() => {
    applyTheme(theme, reducedMotion, palette);
    if (theme !== "system") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system", reducedMotion, palette);
    mq?.addEventListener("change", onChange);
    return () => mq?.removeEventListener("change", onChange);
  }, [theme, reducedMotion, palette]);

  useEffect(() => {
    if (!settings) return;
    useThemeStore.setState({
      theme: settings.theme,
      ...(settings.palette ? { palette: settings.palette } : {}),
      reducedMotion: settings.reduced_motion,
      render3d: settings.render_3d,
    });
  }, [settings]);

  return <>{children}</>;
}

/** Change the theme locally and, when logged in, save it to the workspace settings. */
export function useSetTheme() {
  const { data: user } = useMe();
  return useCallback(
    (theme: ThemeChoice) => {
      useThemeStore.getState().setTheme(theme);
      if (user) api.patch("/api/settings", { theme }).catch(() => undefined);
    },
    [user],
  );
}

/** Change the colour palette locally and, when logged in, save it to the workspace settings. */
export function useSetPalette() {
  const { data: user } = useMe();
  return useCallback(
    (palette: PaletteId) => {
      useThemeStore.getState().setPalette(palette);
      if (user) api.patch("/api/settings", { palette }).catch(() => undefined);
    },
    [user],
  );
}
