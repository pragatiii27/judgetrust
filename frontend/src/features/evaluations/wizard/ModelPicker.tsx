import { AlertTriangle, Check, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { useOllamaStatus } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Lists models that are actually installed right now. Nothing is assumed from a static list. */
export function ModelPicker({
  role,
  value,
  onChange,
  other,
}: {
  role: "target" | "judge";
  value: string;
  onChange: (m: string) => void;
  other?: string;
}) {
  const { data, isLoading, isFetching, refetch } = useOllamaStatus();
  const accent = role === "target" ? "border-accent bg-accent/8" : "border-cyan bg-cyan/8";
  const tag = role === "target" ? "bg-accent/15 text-accent-text" : "bg-cyan/15 text-cyan";

  if (isLoading) return <p className="text-sm text-fg-muted">Checking installed models…</p>;
  if (!data?.reachable)
    return (
      <div className="rounded-md border border-error/30 bg-error/10 p-4 text-sm">
        <p className="font-medium text-error">Ollama is not reachable.</p>
        <p className="mt-1 text-fg-muted">{data?.error}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={cn(isFetching && "animate-spin")} /> Check again
        </Button>
      </div>
    );
  if (data.models.length === 0)
    return (
      <div className="rounded-md border border-warning/30 bg-warning/10 p-4 text-sm">
        <p className="font-medium">No models installed.</p>
        <p className="mt-1 text-fg-muted">
          Run <code className="font-mono">ollama pull qwen2.5:1.5b</code> in a terminal, then check again. See{" "}
          <Link to="/app/settings" className="text-accent-text hover:underline">
            Settings
          </Link>
          .
        </p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={cn(isFetching && "animate-spin")} /> Check again
        </Button>
      </div>
    );

  const missing = value && !data.models.some((m) => m.name === value);
  return (
    <div className="space-y-3">
      {missing && (
        <p className="flex items-center gap-2 text-sm text-warning">
          <AlertTriangle className="size-4" /> “{value}” is no longer installed. Pick another model.
        </p>
      )}
      <div role="radiogroup" aria-label={role === "target" ? "Target model" : "Judge model"} className="grid gap-2 sm:grid-cols-2">
        {data.models.map((m) => {
          const selected = m.name === value;
          return (
            <button
              key={m.name}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(m.name)}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                selected ? accent : "border-border bg-surface hover:bg-surface-2",
              )}
            >
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", selected ? "border-transparent bg-fg text-bg" : "border-border")}>
                {selected && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-sm">{m.name}</span>
                <span className="mt-0.5 block text-xs text-fg-muted">
                  {[m.parameter_size, m.quantization, formatBytes(m.size_bytes)].filter(Boolean).join(" · ")}
                </span>
              </span>
              {m.name === other && (
                <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", role === "target" ? "bg-cyan/15 text-cyan" : "bg-accent/15 text-accent-text")}>
                  {role === "target" ? "judge" : "target"}
                </span>
              )}
              {selected && <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", tag)}>{role}</span>}
            </button>
          );
        })}
      </div>
      <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
        <RefreshCw className={cn(isFetching && "animate-spin")} /> Refresh list
      </Button>
    </div>
  );
}
