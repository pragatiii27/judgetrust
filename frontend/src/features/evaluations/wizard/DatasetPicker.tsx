import { Check, Database, Upload } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatasetImportDialog } from "@/features/datasets/DatasetImportDialog";
import { useDatasetItems, useDatasets, useInstallSamples } from "@/lib/evalQueries";
import { cn } from "@/lib/utils";

export function DatasetPicker({ value, onChange }: { value: string; onChange: (versionId: string) => void }) {
  const { data: datasets, isLoading } = useDatasets();
  const install = useInstallSamples();
  const [importing, setImporting] = useState(false);
  const selected = datasets?.find((d) => d.latest?.id === value);
  const hasSamples = datasets?.some((d) => d.is_sample);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => setImporting(true)}>
          <Upload /> Import CSV / JSON
        </Button>
        {!hasSamples && (
          <Button variant="outline" size="sm" onClick={() => install.mutate()} disabled={install.isPending}>
            <Database /> Add sample datasets
          </Button>
        )}
      </div>
      {isLoading && <p className="text-sm text-fg-muted">Loading datasets…</p>}
      {datasets && datasets.length === 0 && (
        <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-fg-muted">
          No datasets yet. Import a file, or add the built-in samples to try things out.
        </p>
      )}
      <div role="radiogroup" aria-label="Dataset" className="grid gap-2 sm:grid-cols-2">
        {datasets?.map((d) => {
          const v = d.latest;
          if (!v) return null;
          const on = v.id === value;
          return (
            <button
              key={d.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(v.id)}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                on ? "border-accent bg-accent/8" : "border-border bg-surface hover:bg-surface-2",
              )}
            >
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", on ? "border-transparent bg-fg text-bg" : "border-border")}>
                {on && <Check className="size-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{d.name}</span>
                  {d.is_sample && <Badge tone="accent">sample</Badge>}
                </span>
                <span className="mt-1 block text-xs text-fg-muted">
                  {v.row_count} rows · v{v.version} · fields: {v.fields.join(", ")}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {selected?.latest && <DatasetPreviewTable versionId={selected.latest.id} />}
      <DatasetImportDialog open={importing} onOpenChange={setImporting} onCreated={(d) => d.latest && onChange(d.latest.id)} />
    </div>
  );
}

export function DatasetPreviewTable({ versionId }: { versionId: string }) {
  const { data } = useDatasetItems(versionId, 0, 5);
  if (!data) return null;
  const hasExpected = data.items.some((i) => i.expected);
  const hasContext = data.items.some((i) => i.context);
  return (
    <div>
      <p className="mb-1.5 text-xs text-fg-muted">
        First {data.items.length} of {data.total} rows
      </p>
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-xs">
          <thead className="bg-surface-2 text-left">
            <tr>
              <th className="px-2 py-1.5 font-medium">#</th>
              <th className="px-2 py-1.5 font-medium">Prompt</th>
              {hasExpected && <th className="px-2 py-1.5 font-medium">Expected</th>}
              {hasContext && <th className="px-2 py-1.5 font-medium">Context</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.items.map((i) => (
              <tr key={i.id}>
                <td className="px-2 py-1.5 font-mono text-fg-muted">{i.idx + 1}</td>
                <td className="max-w-72 truncate px-2 py-1.5" title={i.prompt}>
                  {i.prompt}
                </td>
                {hasExpected && (
                  <td className="max-w-48 truncate px-2 py-1.5" title={i.expected ?? ""}>
                    {i.expected ?? "—"}
                  </td>
                )}
                {hasContext && (
                  <td className="max-w-60 truncate px-2 py-1.5" title={i.context ?? ""}>
                    {i.context ?? "—"}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
