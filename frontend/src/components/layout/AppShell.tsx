import { Outlet } from "react-router-dom";
import { Tour, useAutoTour } from "@/features/tour/Tour";
import { LiveEvents } from "@/providers/LiveEvents";
import { CommandPalette } from "./CommandPalette";
import { ExecutionDrawer } from "./ExecutionDrawer";
import { LabellerBanner } from "./LabellerBanner";
import { Toaster } from "./Toaster";
import { TopNav } from "./TopNav";

export function AppShell() {
  useAutoTour();
  return (
    <div className="jt-app-bg flex min-h-full flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      <TopNav />
      <LabellerBanner />
      <main id="main" className="min-w-0 flex-1 overflow-x-clip">
        <Outlet />
      </main>
      <CommandPalette />
      <ExecutionDrawer />
      <Toaster />
      <LiveEvents />
      <Tour />
    </div>
  );
}
