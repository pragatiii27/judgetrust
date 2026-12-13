import { Link } from "react-router-dom";
import { Tooltip } from "@/components/ui/tooltip";
import { IS_DEMO } from "@/lib/demo";
import { useOllamaStatus } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** Shows the real result of the last Ollama check. Click goes to Settings. */
export function OllamaStatusBadge() {
  const { data, isLoading, isError } = useOllamaStatus();

  let tone = "bg-fg-muted";
  let label = "Checking Ollama…";
  let detail = "Contacting the local Ollama server.";
  if (IS_DEMO) {
    tone = "bg-accent";
    label = "Runs on Ollama";
    detail = "Models run on your own computer with Ollama. The results shown were produced that way.";
  } else if (isError) {
    tone = "bg-error";
    label = "Status unknown";
    detail = "The backend could not be reached.";
  } else if (data && !data.reachable) {
    tone = "bg-error";
    label = "Ollama offline";
    detail = data.error ?? "Not reachable.";
  } else if (data?.reachable) {
    const n = data.models.length;
    tone = n > 0 ? "bg-success" : "bg-warning";
    label = n > 0 ? `Ollama · ${n} model${n === 1 ? "" : "s"}` : "Ollama · no models";
    detail = n > 0 ? `Connected to ${data.url} (v${data.version})` : "Connected, but no models are installed.";
  }

  return (
    <Tooltip content={detail} side="bottom">
      <Link
        to="/app/settings"
        className="flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs text-fg-muted hover:bg-surface-2"
        aria-label={`${label}. ${detail}`}
      >
        <span className={cn("size-2 rounded-full", tone, isLoading && "animate-pulse")} aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
      </Link>
    </Tooltip>
  );
}
