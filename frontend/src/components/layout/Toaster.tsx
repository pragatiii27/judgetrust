import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToasts } from "@/stores/toast";

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed left-1/2 top-4 z-[60] flex w-[min(92vw,28rem)] -translate-x-1/2 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-md border bg-surface px-4 py-3 text-sm shadow-lg",
            t.tone === "error" && "border-error/40",
            t.tone === "success" && "border-success/40",
            t.tone === "info" && "border-border",
          )}
        >
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", t.tone === "error" ? "bg-error" : t.tone === "success" ? "bg-success" : "bg-accent")} />
          <p className="flex-1">{t.message}</p>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-fg-muted hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
