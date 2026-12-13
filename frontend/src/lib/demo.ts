/**
 * Read-only demo mode for the public website (built with `npm run build:demo`).
 *
 * There's no backend. Every answer comes from /demo/snapshot.json, which `python -m app.cli snapshot`
 * recorded from a real JudgeTrust workspace. Lists are recorded whole and filtered, sorted and paged here,
 * the same way the API does it. Anything that would change data, or a view that wasn't recorded, gets a
 * clear explanation instead of made-up data.
 */

export const IS_DEMO = import.meta.env.VITE_DEMO === "1";
export const DEMO_REPO = (import.meta.env.VITE_DEMO_REPO as string | undefined) || "";

interface Recorded {
  status: number;
  body: unknown;
}
export interface Snapshot {
  meta: { recorded_at: string; runs: number; files: number };
  api: Record<string, Recorded>;
  collections: Record<string, Record<string, unknown>[]>;
}

export class DemoError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const READ_ONLY =
  "Running models needs JudgeTrust with Ollama on your own computer. Setup takes a few minutes: see the README on GitHub.";
const NOT_RECORDED = "This view isn't available here. Run JudgeTrust on your own computer to see it.";

let snapshot: Promise<Snapshot> | null = null;
let settings: Record<string, unknown> | null = null; // appearance changes live only in this browser tab
export function loadSnapshot(): Promise<Snapshot> {
  snapshot ??= fetch("/demo/snapshot.json").then((r) => {
    if (!r.ok) throw new DemoError(0, "demo_missing", "The demo data couldn't be loaded.");
    return r.json() as Promise<Snapshot>;
  });
  return snapshot;
}

/** Same key as the recorder: path + sorted, non-empty parameters, not URL-encoded. */
export function demoKey(path: string, params: URLSearchParams): string {
  const pairs = [...params.entries()].filter(([, v]) => v !== "").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return pairs.length ? `${path}?${pairs.map(([k, v]) => `${k}=${v}`).join("&")}` : path;
}

const str = (v: unknown) => (typeof v === "string" ? v : "").toLowerCase();

function page<T>(items: T[], params: URLSearchParams, defaultSize: number) {
  const p = Math.max(1, Number(params.get("page") ?? 1));
  const size = Math.max(1, Number(params.get("page_size") ?? defaultSize));
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, page_size: size };
}

type Row = Record<string, any>;

/** Lists the API filters itself: done here the same way, over the full recorded list. */
function fromCollection(snap: Snapshot, path: string, params: URLSearchParams): unknown | undefined {
  const q = (params.get("q") ?? "").trim().toLowerCase();
  if (path === "/api/runs" && snap.collections[path]) {
    const rows = (snap.collections[path] as Row[]).filter(
      (r) => !q || [r.experiment_name, r.target_model, r.judge_model].some((v) => str(v).includes(q)),
    );
    return page(rows, params, 25);
  }
  if (path === "/api/evaluations" && snap.collections[path]) {
    const status = (params.get("status") ?? "").split(",").filter(Boolean);
    let rows = (snap.collections[path] as Row[]).filter((r) => {
      const run = r.latest_run ?? {};
      const hay = [r.name, r.description, run.target_model, run.judge_model, run.dataset?.name];
      return (!q || hay.some((v) => str(v).includes(q))) && (!status.length || status.includes(run.status));
    });
    const sort = params.get("sort") ?? "created_desc";
    const by = sort.startsWith("name") ? (r: Row) => str(r.name) : (r: Row) => String(r.created_at);
    rows = [...rows].sort((a, b) => (by(a) < by(b) ? -1 : by(a) > by(b) ? 1 : 0));
    if (sort.endsWith("desc")) rows.reverse();
    return page(rows, params, 20);
  }
  const cases = path.match(/^\/api\/runs\/[^/]+\/cases$/);
  if (cases && snap.collections[path]) {
    const verdict = params.get("verdict") ?? "";
    const [crit, want] = (params.get("criterion") ?? "").split(":");
    const rows = (snap.collections[path] as Row[]).filter(
      (r) =>
        (!verdict || (verdict === "pending" ? r.verdict == null : verdict.split(",").includes(r.verdict))) &&
        (!q || str(r.prompt).includes(q)) &&
        (!crit || r.criteria?.[crit] === want),
    );
    return page(rows, params, 50);
  }
  if (/^\/api\/datasets\/versions\/[^/]+\/items$/.test(path) && snap.collections[path]) {
    const all = snap.collections[path];
    const offset = Number(params.get("offset") ?? 0);
    const limit = Number(params.get("limit") ?? 20);
    return { items: all.slice(offset, offset + limit), total: all.length };
  }
  // A case opened from a filtered list: same case, with previous/next inside that filter.
  const caseDetail = path.match(/^(\/api\/runs\/[^/]+\/cases)\/[^/]+$/);
  if (caseDetail && params.get("verdict")) {
    const base = snap.api[path];
    const list = snap.collections[caseDetail[1]] as Row[] | undefined;
    if (base?.status === 200 && list) {
      const wanted = params.get("verdict")!.split(",");
      const inFilter = list.filter((r) => wanted.includes(r.verdict));
      const c = base.body as Row;
      const before = inFilter.filter((r) => r.idx < c.idx);
      const after = inFilter.filter((r) => r.idx > c.idx);
      return { ...c, prev_id: before.at(-1)?.id ?? null, next_id: after[0]?.id ?? null };
    }
  }
  return undefined;
}

export async function demoRequest<T>(method: string, url: string, body?: unknown): Promise<T> {
  const snap = await loadSnapshot();
  const u = new URL(url, "http://demo.local");
  const path = u.pathname;
  if (path === "/api/settings") {
    settings ??= { ...((snap.api["/api/settings"]?.body as object) ?? {}) };
    if (method === "PATCH") Object.assign(settings, body as object); // works, just isn't saved anywhere
    return { ...settings } as T;
  }
  if (method !== "GET") {
    if (path === "/api/auth/logout") return undefined as T;
    if (path === "/api/auth/login") return snap.api["/api/auth/me"].body as T;
    throw new DemoError(403, "demo_read_only", READ_ONLY);
  }
  const hit = snap.api[demoKey(path, u.searchParams)];
  if (hit) {
    if (hit.status >= 400) {
      const err = (hit.body as { error?: { code: string; message: string } })?.error;
      throw new DemoError(hit.status, err?.code ?? "http_error", err?.message ?? NOT_RECORDED);
    }
    return hit.body as T;
  }
  const derived = fromCollection(snap, path, u.searchParams);
  if (derived !== undefined) return derived as T;
  throw new DemoError(404, "not_in_demo", NOT_RECORDED);
}

/** Reports and exports are static files in the demo. */
export function demoFileHref(path: string): string {
  return `/demo/files${path.split("?")[0]}`;
}
