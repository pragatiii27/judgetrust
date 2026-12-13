import { ActivityCard } from "@/features/settings/ActivityCard";
import { ApiTokensCard } from "@/features/settings/ApiTokensCard";
import { TeamCard } from "@/features/settings/TeamCard";
import { RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/data/PageHeader";
import { DatasetsCard } from "@/features/datasets/DatasetsCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBytes, shortDigest } from "@/lib/format";
import { useAppSettings, useMe, useOllamaStatus, useUpdateSettings } from "@/lib/queries";
import type { ThemeChoice } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Swatch } from "@/components/layout/ThemeMenu";
import { PALETTES } from "@/lib/palettes";
import { useSetPalette, useSetTheme } from "@/providers/ThemeProvider";
import { type Render3D, useThemeStore } from "@/stores/theme";

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 pb-16 pt-8 sm:px-8">
      <PageHeader title="Settings" description="Local models, appearance and account." />
      <ModelsCard />
      <DatasetsCard />
      <AppearanceCard />
      <TeamCard />
      <ApiTokensCard />
      <ActivityCard />
      <AccountCard />
    </div>
  );
}

function ModelsCard() {
  const { data, isLoading, isFetching, refetch, error } = useOllamaStatus();
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle>Local models (Ollama)</CardTitle>
          <CardDescription>Checked live against the Ollama server. Models are never downloaded automatically.</CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={cn(isFetching && "animate-spin")} /> Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <p className="text-sm text-fg-muted">Checking Ollama…</p>}
        {error && <p className="text-sm text-error">{error.message}</p>}
        {data && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {data.reachable ? <Badge tone="success">Connected</Badge> : <Badge tone="error">Not reachable</Badge>}
            <span className="font-mono text-xs text-fg-muted">{data.url}</span>
            {data.version && <span className="text-xs text-fg-muted">v{data.version}</span>}
            <span className="text-xs text-fg-muted">· checked {new Date(data.checked_at).toLocaleTimeString()}</span>
          </div>
        )}
        {data && !data.reachable && <p className="text-sm text-fg-muted">{data.error}</p>}

        {data?.reachable && data.models.length > 0 && (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-fg-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Model</th>
                  <th className="px-3 py-2 font-medium">Family</th>
                  <th className="px-3 py-2 font-medium">Params</th>
                  <th className="px-3 py-2 font-medium">Quant</th>
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Digest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.models.map((m) => (
                  <tr key={m.name}>
                    <td className="px-3 py-2 font-mono text-xs">{m.name}</td>
                    <td className="px-3 py-2">{m.family ?? "—"}</td>
                    <td className="px-3 py-2">{m.parameter_size ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{m.quantization ?? "—"}</td>
                    <td className="px-3 py-2">{formatBytes(m.size_bytes)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-fg-muted">{shortDigest(m.digest)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data?.reachable && data.models.length > 0 && <DefaultModels models={data.models.map((m) => m.name)} />}

        <details className="rounded-md bg-surface-2 p-3 text-sm" open={data ? !data.reachable || data.models.length === 0 : false}>
          <summary className="cursor-pointer font-medium">How to install Ollama and models</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-fg-muted">
            <li>
              Install Ollama for Windows from <span className="font-mono">ollama.com/download</span> and start it.
            </li>
            <li>
              Pull a model in a terminal, for example{" "}
              <code className="font-mono text-fg">ollama pull qwen2.5:1.5b</code> (fast, about 1 GB) or{" "}
              <code className="font-mono text-fg">ollama pull qwen2.5:3b</code> (better, about 2 GB).
            </li>
            <li>Come back here and press Refresh.</li>
          </ol>
          <p className="mt-2 text-xs text-fg-muted">
            On a CPU-only machine, 1–3B models are the practical range. Larger models work but are much slower.
          </p>
        </details>
      </CardContent>
    </Card>
  );
}

function DefaultModels({ models }: { models: string[] }) {
  const { data: settings } = useAppSettings();
  const update = useUpdateSettings();
  const field = (key: "default_target_model" | "default_judge_model", label: string, hint: string) => {
    const value = settings?.[key] ?? "";
    const missing = value && !models.includes(value);
    return (
      <label className="block space-y-1.5 text-sm">
        <span className="font-medium">{label}</span>
        <select
          className="block h-9 w-full rounded-md border border-border bg-surface px-2 font-mono text-xs"
          value={value}
          onChange={(e) => update.mutate({ [key]: e.target.value || null })}
          disabled={!settings || update.isPending}
        >
          <option value="">No default</option>
          {missing && <option value={value}>{value} (not installed)</option>}
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <span className="block text-xs text-fg-muted">{hint}</span>
      </label>
    );
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {field("default_target_model", "Default target model", "The model being evaluated.")}
      {field("default_judge_model", "Default judge model", "The model that grades answers. Can differ from the target.")}
    </div>
  );
}

function AppearanceCard() {
  const theme = useThemeStore((s) => s.theme);
  const palette = useThemeStore((s) => s.palette);
  const setPalette = useSetPalette();
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const render3d = useThemeStore((s) => s.render3d);
  const setTheme = useSetTheme();
  const update = useUpdateSettings();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>Saved to this workspace.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Colours</legend>
          <div className="inline-flex gap-1 rounded-full border border-border p-1" role="radiogroup" aria-label="Colours">
            {PALETTES.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={palette === p.id}
                onClick={() => setPalette(p.id)}
                className={cn(
                  "flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm",
                  palette === p.id ? "bg-surface-2 font-medium text-fg ring-1 ring-accent" : "text-fg-muted hover:bg-surface-2",
                )}
              >
                <Swatch colors={p.swatch} /> {p.label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Theme</legend>
          <div className="inline-flex gap-1 rounded-full border border-border p-1" role="radiogroup" aria-label="Theme">
            {(["light", "dark", "system"] as ThemeChoice[]).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={theme === t}
                onClick={() => setTheme(t)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-sm capitalize",
                  theme === t ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-surface-2",
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--accent)]"
            checked={reducedMotion}
            onChange={(e) => {
              useThemeStore.getState().setReducedMotion(e.target.checked);
              update.mutate({ reduced_motion: e.target.checked });
            }}
          />
          Reduce motion
          <span className="text-fg-muted">(also follows your OS setting)</span>
        </label>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">3D rendering</legend>
          <div className="inline-flex rounded-md border border-border p-0.5" role="radiogroup" aria-label="3D rendering">
            {(
              [
                ["high", "High"],
                ["low", "Low"],
                ["off", "Off (2D)"],
              ] as [Render3D, string][]
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={render3d === v}
                onClick={() => {
                  useThemeStore.getState().setRender3d(v);
                  update.mutate({ render_3d: v });
                }}
                className={cn(
                  "rounded px-3 py-1.5 text-sm",
                  render3d === v ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-surface-2",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-fg-muted">
            Low uses less GPU (no anti-aliasing, fewer particles). Off shows the same network in 2D.
          </p>
        </fieldset>
      </CardContent>
    </Card>
  );
}

function AccountCard() {
  const { data: user } = useMe();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
        <CardDescription>Local account. Password reset runs from the backend folder on this machine.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p>
          <span className="text-fg-muted">Name:</span> {user?.display_name}
        </p>
        <p>
          <span className="text-fg-muted">Email:</span> <span className="font-mono">{user?.email}</span>
        </p>
        <p className="pt-2 text-xs text-fg-muted">
          Reset: <code className="font-mono">python -m app.cli reset-password {user?.email}</code>
        </p>
      </CardContent>
    </Card>
  );
}
