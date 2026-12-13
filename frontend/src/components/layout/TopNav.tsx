import { Check, Compass, Loader2, LogOut, Search, Settings, User as UserIcon, Users } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { OllamaStatusBadge } from "@/components/data/OllamaStatusBadge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useActiveRuns } from "@/lib/evalQueries";
import { NAV_ITEMS } from "@/lib/nav";
import { useLogout, useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useMemberships, useSwitchWorkspace } from "@/lib/team";
import { useUiStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import { Logo } from "./Logo";
import { ThemeMenu } from "./ThemeMenu";

/** Name used by the walkthrough to point at a page's link. */
const tourName = (to: string) => `nav-${to === "/app" ? "overview" : to.split("/").pop()}`;

const PAGES = NAV_ITEMS.filter((i) => i.to !== "/app/settings");
const SETTINGS = NAV_ITEMS.find((i) => i.to === "/app/settings")!;

/** Shows the running experiment, if any. Links straight to it. */
function ActiveRunIndicator() {
  const { data } = useActiveRuns();
  const running = data?.find((r) => r.status === "running");
  if (!running) return null;
  return (
    <Link
      to={`/app/runs/${running.id}`}
      className="hidden items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs text-accent-text 2xl:flex"
      aria-label={`Running: ${running.experiment_name}, ${running.done_cases} of ${running.total_cases} cases done`}
    >
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      <span className="max-w-32 truncate">{running.experiment_name}</span>
      <span className="tabular">
        {running.done_cases}/{running.total_cases}
      </span>
    </Link>
  );
}

/** Your own workspace and any you were added to as a labeller. Hidden when there's only yours. */
function WorkspaceItems() {
  const { data: memberships } = useMemberships();
  const active = useWorkspaceStore((s) => s.active);
  const switchTo = useSwitchWorkspace();
  const navigate = useNavigate();
  if (!memberships?.length) return null;
  const go = (ws: { id: string; name: string } | null) => {
    switchTo(ws);
    navigate(ws ? "/app/reliability" : "/app");
  };
  return (
    <>
      <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => go(null)} aria-current={active ? undefined : "true"}>
        {active ? <Users className="opacity-0" /> : <Check />} Your workspace
      </DropdownMenuItem>
      {memberships.map((m) => (
        <DropdownMenuItem
          key={m.workspace_id}
          onSelect={() => go({ id: m.workspace_id, name: m.name })}
          aria-current={active?.id === m.workspace_id ? "true" : undefined}
        >
          {active?.id === m.workspace_id ? <Check /> : <Users />} {m.name}
          <span className="ml-auto text-xs text-fg-muted">labeller</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  );
}

function AccountMenu() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const setTour = useUiStore((s) => s.setTourOpen);
  const activeWs = useWorkspaceStore((s) => s.active);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="flex size-9 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-fg"
        >
          {user?.display_name.slice(0, 1).toUpperCase() ?? <UserIcon className="size-4" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block font-medium text-fg">{user?.display_name}</span>
          <span className="block font-mono">{user?.email}</span>
          <span className="mt-1.5 block">Workspace: {activeWs?.name ?? user?.workspace.name}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <WorkspaceItems />
        <DropdownMenuItem onSelect={() => setTour(true)}>
          <Compass /> Take the walkthrough
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/app/settings")}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) })}
        >
          <LogOut /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const pill = ({ isActive }: { isActive: boolean }) =>
  cn(
    "flex shrink-0 items-center gap-2 rounded-full px-3 py-2 text-sm transition-colors",
    isActive ? "bg-accent font-medium text-accent-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
  );

/** Floating glass bar: brand, the page pill, then tools. Replaces the old sidebar + top bar. */
export function TopNav() {
  const openPalette = useUiStore((s) => s.setPaletteOpen);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div className="jt-glass mx-auto flex h-14 max-w-[1480px] items-center gap-3 rounded-full pl-4 pr-2 shadow-[0_10px_40px_-20px_rgba(0,0,0,0.6)]">
        <Link to="/app" className="shrink-0">
          <Logo textClassName="max-sm:sr-only" />
        </Link>

        <nav aria-label="Main navigation" className="mx-auto hidden items-center gap-0.5 lg:flex">
          {PAGES.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/app"}
              className={pill}
              title={item.description}
              data-tour={tourName(item.to)}
            >
              <item.icon className="size-4" aria-hidden="true" />
              <span className="hidden xl:inline">{item.short}</span>
              <span className="sr-only xl:hidden">{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1 lg:ml-0">
          <ActiveRunIndicator />
          <button
            type="button"
            onClick={() => openPalette(true)}
            className="hidden h-9 items-center gap-2 rounded-full px-3 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg sm:flex"
          >
            <Search className="size-4" aria-hidden="true" />
            <span className="sr-only">Search or jump to…</span>
            <kbd className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
          </button>
          <span data-tour="ollama" className="rounded-full">
            <OllamaStatusBadge />
          </span>
          <span data-tour="theme" className="rounded-full">
            <ThemeMenu />
          </span>
          <Button asChild variant="ghost" size="icon">
            <NavLink to={SETTINGS.to} aria-label="Settings">
              <SETTINGS.icon />
            </NavLink>
          </Button>
          <span data-tour="account" className="rounded-full">
            <AccountMenu />
          </span>
        </div>
      </div>

      {/* Below lg: every page as a scrolling row of pills. */}
      <nav
        aria-label="Main navigation"
        className="mx-auto mt-2 flex max-w-[1480px] gap-1 overflow-x-auto rounded-full border border-border bg-surface/70 p-1 backdrop-blur lg:hidden"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === "/app"} className={pill} data-tour={tourName(item.to)}>
            <item.icon className="size-3.5" aria-hidden="true" />
            <span className="text-xs">{item.short}</span>
          </NavLink>
        ))}
      </nav>
    </header>
  );
}
