import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Save, Search, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import type { Dataset, DatasetItem, DatasetVersion } from "@/lib/types";
import { useIsLabeller } from "@/lib/team";
import { toast } from "@/stores/toast";

interface Row {
  key: string;
  prompt: string;
  expected: string;
  context: string;
  metadata: Record<string, unknown>;
  /** The row as loaded, to show what changed. Null for a new row. */
  original: { prompt: string; expected: string; context: string } | null;
}

type Detail = Dataset & { versions: DatasetVersion[] };

const PAGE = 20;
let nextKey = 0;

async function loadAll(versionId: string, total: number): Promise<DatasetItem[]> {
  const out: DatasetItem[] = [];
  for (let offset = 0; offset < total; offset += 200) {
    const p = await api.get<{ items: DatasetItem[] }>(`/api/datasets/versions/${versionId}/items?offset=${offset}&limit=200`);
    out.push(...p.items);
  }
  return out;
}

const toRow = (i: DatasetItem): Row => {
  const r = { prompt: i.prompt, expected: i.expected ?? "", context: i.context ?? "" };
  return { key: `r${nextKey++}`, ...r, metadata: i.metadata, original: r };
};

const changed = (r: Row) =>
  !r.original || r.prompt !== r.original.prompt || r.expected !== r.original.expected || r.context !== r.original.context;

/** Edit a dataset's rows. Saving makes a new version; runs that used the old one keep it. */
export function DatasetEditPage() {
  const { datasetId = "" } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const labeller = useIsLabeller();
  const { data: ds } = useQuery({ queryKey: ["dataset", datasetId], queryFn: () => api.get<Detail>(`/api/datasets/${datasetId}`) });
  const base = ds?.latest;
  const items = useQuery({
    queryKey: ["dataset-items-all", base?.id],
    enabled: !!base,
    queryFn: () => loadAll(base!.id, base!.row_count),
  });

  const [rows, setRows] = useState<Row[] | null>(null);
  const [removed, setRemoved] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);
  useEffect(() => {
    if (savedOk) navigate("/app/settings");
  }, [savedOk, navigate]);

  useEffect(() => {
    if (items.data && ds && rows === null) {
      setRows(items.data.map(toRow));
      setName(ds.name);
      setDescription(ds.description);
    }
  }, [items.data, ds, rows]);

  const stats = useMemo(() => {
    const r = rows ?? [];
    return { added: r.filter((x) => !x.original).length, edited: r.filter((x) => x.original && changed(x)).length };
  }, [rows]);
  const detailsChanged = !!ds && (name !== ds.name || description !== ds.description);
  const dirty = stats.added + stats.edited + removed > 0 || detailsChanged;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !saving && !savedOk && currentLocation.pathname !== nextLocation.pathname);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = (rows ?? []).map((r, i) => ({ r, n: i + 1 }));
    return q ? all.filter(({ r }) => `${r.prompt}\n${r.expected}\n${r.context}`.toLowerCase().includes(q)) : all;
  }, [rows, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice(page * PAGE, page * PAGE + PAGE);

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) =>
    setRows((rs) => {
      const r = rs!.find((x) => x.key === key);
      if (r?.original) setRemoved((n) => n + 1);
      return rs!.filter((x) => x.key !== key);
    });
  const add = () => {
    setRows((rs) => [...rs!, { key: `r${nextKey++}`, prompt: "", expected: "", context: "", metadata: {}, original: null }]);
    setQuery("");
    setPage(Math.floor((rows?.length ?? 0) / PAGE));
  };

  const save = async () => {
    if (!ds || !base || !rows) return;
    setSaving(true);
    setError(null);
    try {
      const out = await api.put<Detail>(`/api/datasets/${ds.id}`, {
        base_version_id: base.id,
        name,
        description,
        rows: rows.map((r) => ({ prompt: r.prompt, expected: r.expected || null, context: r.context || null, metadata: r.metadata })),
      });
      qc.invalidateQueries({ queryKey: ["datasets"] });
      qc.invalidateQueries({ queryKey: ["dataset", datasetId] });
      const v = out.latest!;
      toast.success(
        v.id === base.id
          ? "Saved the name and description."
          : `Saved as version ${v.version} (${v.row_count} rows). Runs that used version ${base.version} keep it.`,
      );
      setSavedOk(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!ds || !base || rows === null) {
    return <div className="mx-auto mt-10 h-60 max-w-5xl animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 pb-28 pt-8 sm:px-8">
      <Link to="/app/settings" className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden="true" /> Datasets
      </Link>
      <PageHeader
        title={`Edit ${ds.name}`}
        description={`Editing version ${base.version} (${base.row_count} rows). Saving creates version ${base.version + 1}; runs that used older versions keep exactly the data they ran on.`}
      />
      {labeller && (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          You're a labeller in this workspace, so you can look but not save.
        </p>
      )}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="text-xs text-fg-muted">Name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          </label>
          <label className="grid gap-1 text-sm sm:row-span-2">
            <span className="text-xs text-fg-muted">Description</span>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={4} />
          </label>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative">
          <span className="sr-only">Search rows</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search rows"
            className="h-9 w-64 pl-9"
          />
        </label>
        <Button size="sm" variant="outline" onClick={add}>
          <Plus /> Add row
        </Button>
        <p className="ml-auto text-sm text-fg-muted" aria-live="polite">
          {rows.length} rows · {stats.edited} edited · {stats.added} added · {removed} removed
        </p>
      </div>

      <ol className="space-y-3">
        {shown.map(({ r, n }) => (
          <li key={r.key} className="rounded-xl border border-border bg-surface p-4" aria-label={`Row ${n}`}>
            <div className="mb-2 flex items-center gap-2 text-xs text-fg-muted">
              <span className="font-mono">#{n}</span>
              {!r.original ? <span className="text-success">new</span> : changed(r) && <span className="text-warning">edited</span>}
              {r.original && changed(r) && (
                <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => update(r.key, { ...r.original! })}>
                  <Undo2 className="size-3.5" aria-hidden="true" /> Undo <span className="sr-only">row {n}</span>
                </button>
              )}
              <button type="button" className="ml-auto inline-flex items-center gap-1 hover:text-error" onClick={() => remove(r.key)}>
                <Trash2 className="size-3.5" aria-hidden="true" /> Remove <span className="sr-only">row {n}</span>
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {(["prompt", "expected", "context"] as const).map((f) => (
                <label key={f} className="grid gap-1 text-sm">
                  <span className="text-xs text-fg-muted">
                    {f === "prompt" ? "Prompt (required)" : f === "expected" ? "Expected answer" : "Context"}
                  </span>
                  <Textarea
                    value={r[f]}
                    rows={3}
                    onChange={(e) => update(r.key, { [f]: e.target.value })}
                    aria-invalid={f === "prompt" && !r.prompt.trim() ? true : undefined}
                  />
                </label>
              ))}
            </div>
          </li>
        ))}
        {!shown.length && <li className="text-sm text-fg-muted">No rows match “{query}”.</li>}
      </ol>
      {pages > 1 && (
        <nav aria-label="Row pages" className="flex items-center gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-fg-muted">
            Page {page + 1} of {pages}
          </span>
          <Button size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </nav>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-bg/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          {error ? (
            <p role="alert" className="text-sm text-error">{error}</p>
          ) : (
            <p className="text-sm text-fg-muted">{dirty ? "Unsaved changes." : "No changes yet."}</p>
          )}
          <Button variant="ghost" className="ml-auto" onClick={() => navigate("/app/settings")}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!dirty || saving || labeller}>
            <Save /> {stats.added + stats.edited + removed > 0 ? `Save as version ${base.version + 1}` : "Save"}
          </Button>
        </div>
      </div>

      {blocker.state === "blocked" && (
        <div role="alertdialog" aria-labelledby="leave-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-w-sm rounded-2xl border border-border bg-surface p-5">
            <h2 id="leave-title" className="text-lg">Leave without saving?</h2>
            <p className="mt-1 text-sm text-fg-muted">Your edits to this dataset will be lost.</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => blocker.reset()} autoFocus>
                Keep editing
              </Button>
              <Button variant="destructive" onClick={() => blocker.proceed()}>
                Leave
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
