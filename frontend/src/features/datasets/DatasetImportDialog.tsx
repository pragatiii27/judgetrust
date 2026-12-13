import { FileUp, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { useCreateDataset, usePreviewDataset } from "@/lib/evalQueries";
import type { ColumnMapping, Dataset, DatasetPreview } from "@/lib/types";

function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const details = e && Array.isArray(e.details) ? (e.details as unknown[]) : [];
  return (
    <div role="alert" className="rounded-md border border-error/30 bg-error/10 p-3 text-sm text-error">
      <p>{(error as Error).message}</p>
      {details.length > 0 && typeof details[0] === "string" && (
        <ul className="mt-1 list-disc pl-5">
          {details.slice(0, 5).map((d) => (
            <li key={String(d)}>{String(d)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Upload → preview → map columns → save. Nothing is stored until "Import". */
export function DatasetImportDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated?: (d: Dataset) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<DatasetPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({ prompt: null, expected: null, context: null, metadata: [] });
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const previewM = usePreviewDataset();
  const create = useCreateDataset();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setName("");
    previewM.reset();
    create.reset();
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    reset();
    setFile(f);
    setName(f.name.replace(/\.(csv|tsv|jsonl?|json)$/i, ""));
    previewM.mutate(f, {
      onSuccess: (p) => {
        setPreview(p);
        setMapping(p.suggested_mapping);
      },
    });
  };

  const setField = (k: "prompt" | "expected" | "context", v: string) => {
    setMapping((m) => {
      const value = v || null;
      const next = { ...m, [k]: value };
      next.metadata = (preview?.columns ?? []).filter((c) => c !== next.prompt && c !== next.expected && c !== next.context && m.metadata.includes(c));
      return next;
    });
  };

  const used = new Set([mapping.prompt, mapping.expected, mapping.context].filter(Boolean));
  const canImport = !!file && !!preview && !!mapping.prompt && !!name.trim() && !create.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="top-[6vh] flex max-h-[88vh] w-[min(94vw,52rem)] flex-col overflow-hidden">
        <div className="border-b border-border p-5">
          <DialogTitle className="text-base font-semibold">Import dataset</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-fg-muted">
            CSV, TSV, JSON (list of objects) or JSONL, up to 10 MB and 5,000 rows. UTF-8 encoded.
          </DialogDescription>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files[0]);
            }}
            className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-center"
          >
            <FileUp className="size-5 text-fg-muted" aria-hidden="true" />
            <p className="text-sm">{file ? <span className="font-mono">{file.name}</span> : "Drop a file here, or"}</p>
            <input
              ref={input}
              type="file"
              accept=".csv,.tsv,.json,.jsonl"
              className="sr-only"
              aria-label="Choose dataset file"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
              {file ? "Choose another file" : "Choose file"}
            </Button>
          </div>

          {previewM.isPending && (
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <Loader2 className="size-4 animate-spin" /> Reading file…
            </p>
          )}
          <ErrorBox error={previewM.error} />

          {preview && (
            <>
              <p className="text-sm text-fg-muted">
                Detected <span className="font-mono">{preview.format.toUpperCase()}</span> with {preview.row_count} rows and {preview.columns.length} columns.
              </p>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-xs">
                  <thead className="bg-surface-2 text-left">
                    <tr>
                      {preview.columns.map((c) => (
                        <th key={c} className="whitespace-nowrap px-2 py-1.5 font-mono font-medium">
                          {c}
                          {c === mapping.prompt && <span className="ml-1 text-accent-text">→ prompt</span>}
                          {c === mapping.expected && <span className="ml-1 text-accent-text">→ expected</span>}
                          {c === mapping.context && <span className="ml-1 text-accent-text">→ context</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.sample_rows.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {preview.columns.map((c) => (
                          <td key={c} className="max-w-56 truncate px-2 py-1.5" title={r[c] ?? ""}>
                            {r[c] ?? <span className="text-fg-muted">empty</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                {(
                  [
                    ["prompt", "Prompt (required)", "What the target model is asked."],
                    ["expected", "Expected answer", "Needed for Correctness."],
                    ["context", "Reference context", "Needed for Faithfulness."],
                  ] as const
                ).map(([k, label, hint]) => (
                  <Field key={k} label={label} htmlFor={`map-${k}`} hint={hint}>
                    <Select id={`map-${k}`} className="w-full font-mono" value={mapping[k] ?? ""} onChange={(e) => setField(k, e.target.value)}>
                      <option value="">{k === "prompt" ? "Choose a column" : "None"}</option>
                      {preview.columns.map((c) => (
                        <option key={c} value={c} disabled={used.has(c) && mapping[k] !== c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ))}
              </div>

              {preview.columns.some((c) => !used.has(c)) && (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium">Keep as metadata</legend>
                  <div className="flex flex-wrap gap-3">
                    {preview.columns
                      .filter((c) => !used.has(c))
                      .map((c) => (
                        <label key={c} className="flex items-center gap-1.5 font-mono text-xs">
                          <input
                            type="checkbox"
                            checked={mapping.metadata.includes(c)}
                            onChange={(e) =>
                              setMapping((m) => ({ ...m, metadata: e.target.checked ? [...m.metadata, c] : m.metadata.filter((x) => x !== c) }))
                            }
                          />
                          {c}
                        </label>
                      ))}
                  </div>
                </fieldset>
              )}

              <Field label="Dataset name" htmlFor="ds-name">
                <Input id="ds-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
              </Field>
              <ErrorBox error={create.error} />
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canImport}
            onClick={() =>
              create.mutate(
                { file: file!, name: name.trim(), description: "", mapping },
                {
                  onSuccess: (d) => {
                    onCreated?.(d);
                    reset();
                    onOpenChange(false);
                  },
                },
              )
            }
          >
            {create.isPending && <Loader2 className="animate-spin" />} Import
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
