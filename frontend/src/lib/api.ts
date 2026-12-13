/** Thin fetch wrapper. All calls are same-origin (/api) and send the session cookie. */
import { DemoError, IS_DEMO, demoFileHref, demoRequest } from "@/lib/demo";
import { activeWorkspaceId, useWorkspaceStore } from "@/stores/workspace";

const WORKSPACE_HEADER = "X-JudgeTrust-Workspace";

/** A plain link to an API file (download, report) that also works while labelling in another workspace. */
export function href(path: string): string {
  if (IS_DEMO) return demoFileHref(path);
  const ws = activeWorkspaceId();
  if (!ws) return path;
  return `${path}${path.includes("?") ? "&" : "?"}ws=${encodeURIComponent(ws)}`;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: { field: string; message: string }[] | unknown;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: ApiErrorBody["details"];

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }

  /** Field-level validation messages keyed by field name. */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { field: string; message: string }[]) {
      if (d.field && !out[d.field]) out[d.field] = d.message.replace(/^Value error, /, "");
    }
    return out;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (IS_DEMO) {
    try {
      return await demoRequest<T>(method, path, body);
    } catch (e) {
      if (e instanceof DemoError) throw new ApiError(e.status, { code: e.code, message: e.message });
      throw e;
    }
  }
  let res: Response;
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = {};
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const ws = activeWorkspaceId();
  if (ws) headers[WORKSPACE_HEADER] = ws;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, {
      code: "network_error",
      message: "Cannot reach the JudgeTrust backend. Is it running on port 8000?",
    });
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err: ApiErrorBody = data?.error ?? { code: "http_error", message: `Request failed (${res.status}).` };
    // Removed from a workspace you were labelling in: go back to your own.
    if (err.code === "workspace_not_found" && ws) useWorkspaceStore.getState().setActive(null);
    throw new ApiError(res.status, err);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
  upload: <T>(path: string, form: FormData) => request<T>("POST", path, form),
};

/** Builds a query string from defined, non-empty values. */
export function qs(params: Record<string, string | number | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}
