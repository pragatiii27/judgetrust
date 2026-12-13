import type { ThemeColors } from "@/hooks/useThemeColors";
import type { Tone } from "./networkModel";

export function toneColor(tone: Tone, c: ThemeColors): string {
  switch (tone) {
    case "success":
      return c.success;
    case "warning":
      return c.warning;
    case "error":
      return c.error;
    case "cyan":
      return c.cyan;
    case "accent":
      return c.accent;
    default:
      return c.fgMuted;
  }
}
