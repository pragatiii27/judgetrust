import { useEffect, useState } from "react";
import { useThemeStore } from "@/stores/theme";

/** True when the user asked for less motion, in the app or in their OS. */
export function useReducedMotion(): boolean {
  const appSetting = useThemeStore((s) => s.reducedMotion);
  const [os, setOs] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setOs(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return appSetting || os;
}
