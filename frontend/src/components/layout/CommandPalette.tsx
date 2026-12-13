import { Command } from "cmdk";
import { LogOut, Monitor, Moon, Plus, Sun, Upload } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { NAV_ITEMS } from "@/lib/nav";
import { useLogout } from "@/lib/queries";
import { useSetTheme } from "@/providers/ThemeProvider";
import { useUiStore } from "@/stores/ui";

const itemCls =
  "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm data-[selected=true]:bg-surface-2 [&_svg]:size-4 [&_svg]:text-fg-muted";

export function CommandPalette() {
  const open = useUiStore((s) => s.paletteOpen);
  const setOpen = useUiStore((s) => s.setPaletteOpen);
  const navigate = useNavigate();
  const setTheme = useSetTheme();
  const logout = useLogout();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useUiStore.getState().paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command label="Command palette" className="flex flex-col">
          <Command.Input
            placeholder="Type a command or page…"
            className="h-12 border-b border-border bg-transparent px-4 text-sm outline-none focus-visible:outline-none"
            autoFocus
          />
          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="px-3 py-6 text-center text-sm text-fg-muted">No results.</Command.Empty>
            <Command.Group heading="Go to" className="text-xs text-fg-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5">
              {NAV_ITEMS.map((item) => (
                <Command.Item
                  key={item.to}
                  value={`${item.label} ${item.description}`}
                  onSelect={() => run(() => navigate(item.to))}
                  className={itemCls}
                >
                  <item.icon />
                  <span className="text-fg">{item.label}</span>
                  <span className="ml-auto truncate text-xs text-fg-muted">{item.description}</span>
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Actions" className="text-xs text-fg-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5">
              <Command.Item value="new evaluation create run" onSelect={() => run(() => navigate("/app/evaluations/new"))} className={itemCls}>
                <Plus /> <span className="text-fg">New evaluation</span>
              </Command.Item>
              <Command.Item value="import dataset upload csv json" onSelect={() => run(() => navigate("/app/settings"))} className={itemCls}>
                <Upload /> <span className="text-fg">Import dataset</span>
              </Command.Item>
            </Command.Group>
            <Command.Group heading="Theme" className="text-xs text-fg-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5">
              <Command.Item onSelect={() => run(() => setTheme("light"))} className={itemCls}>
                <Sun /> <span className="text-fg">Light theme</span>
              </Command.Item>
              <Command.Item onSelect={() => run(() => setTheme("dark"))} className={itemCls}>
                <Moon /> <span className="text-fg">Dark theme</span>
              </Command.Item>
              <Command.Item onSelect={() => run(() => setTheme("system"))} className={itemCls}>
                <Monitor /> <span className="text-fg">System theme</span>
              </Command.Item>
            </Command.Group>
            <Command.Group heading="Account" className="text-xs text-fg-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5">
              <Command.Item
                onSelect={() =>
                  run(() => logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) }))
                }
                className={itemCls}
              >
                <LogOut /> <span className="text-fg">Log out</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
