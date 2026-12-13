import { Database, Pencil, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DatasetPreviewTable } from "@/features/evaluations/wizard/DatasetPicker";
import { useDatasets, useDeleteDataset, useInstallSamples } from "@/lib/evalQueries";
import { formatDateTime, shortDigest } from "@/lib/format";
import type { Dataset } from "@/lib/types";
import { DatasetImportDialog } from "./DatasetImportDialog";

export function DatasetsCard() {
  const { data, isLoading } = useDatasets();
  const install = useInstallSamples();
  const del = useDeleteDataset();
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Dataset | null>(null);
  const hasAllSamples = (data?.filter((d) => d.is_sample).length ?? 0) >= 3;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Datasets</CardTitle>
          <CardDescription>Each import is an immutable, checksummed version. Runs keep their own copy of every input.</CardDescription>
        </div>
        <div className="flex shrink-0 gap-2">
          {!hasAllSamples && (
            <Button variant="outline" size="sm" onClick={() => install.mutate()} disabled={install.isPending}>
              <Database /> Add samples
            </Button>
          )}
          <Button size="sm" onClick={() => setImporting(true)}>
            <Upload /> Import
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading && <p className="text-sm text-fg-muted">Loading…</p>}
        {data?.length === 0 && <p className="text-sm text-fg-muted">No datasets yet.</p>}
        <ul className="divide-y divide-border">
          {data?.map((d) => (
            <li key={d.id} className="py-3">
              <div className="flex items-start gap-3">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {d.name} {d.is_sample && <Badge tone="accent">sample</Badge>}
                  </span>
                  {d.latest && (
                    <span className="mt-0.5 block text-xs text-fg-muted">
                      {d.latest.row_count} rows · v{d.latest.version} · {d.latest.source_format.toUpperCase()} · fields {d.latest.fields.join(", ")} · sha256{" "}
                      <span className="font-mono">{shortDigest(d.latest.checksum_sha256)}</span> · {formatDateTime(d.created_at)}
                      {d.runs_using > 0 && ` · used by ${d.runs_using} run(s)`}
                    </span>
                  )}
                </button>
                <Button variant="ghost" size="icon" asChild>
                  <Link to={`/app/datasets/${d.id}/edit`} aria-label={`Edit ${d.name}`}>
                    <Pencil />
                  </Link>
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${d.name}`} onClick={() => setToDelete(d)}>
                  <Trash2 />
                </Button>
              </div>
              {open === d.id && d.latest && (
                <div className="mt-3">
                  <DatasetPreviewTable versionId={d.latest.id} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
      <DatasetImportDialog open={importing} onOpenChange={setImporting} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.name}"?`}
        confirmLabel="Delete dataset"
        destructive
        pending={del.isPending}
        onConfirm={() => del.mutate(toDelete!.id, { onSuccess: () => setToDelete(null) })}
      >
        <p>All versions of this dataset are removed.</p>
        {!!toDelete?.runs_using && (
          <p>
            {toDelete.runs_using} run(s) used it. Their results stay intact (each run stores its own copy of the inputs and the dataset checksum), but they can't be rerun exactly.
          </p>
        )}
        {toDelete?.is_sample && <p>You can add the sample datasets back at any time.</p>}
        {del.error && <p className="text-error">{del.error.message}</p>}
      </ConfirmDialog>
    </Card>
  );
}
