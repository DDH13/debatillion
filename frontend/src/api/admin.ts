import { API_BASE, ApiError, parseError } from "./client";
import type {
  AdminAnswer,
  AdminAnswerIn,
  AdminPrompt,
  AdminPromptIn,
  AdminPromptSummary,
  AnswerCsvResult,
  PromptStatus,
  Schedule,
  SheetApplyResult,
  SheetApplyRow,
  SheetPreview,
} from "./types";

/** The admin key lives apart from the player token: admin calls never send a bearer token. */
export const ADMIN_KEY = "debatillion.adminKey";

export function getAdminKey(): string | null {
  try {
    return localStorage.getItem(ADMIN_KEY);
  } catch {
    return null;
  }
}

export function setAdminKey(key: string): void {
  localStorage.setItem(ADMIN_KEY, key);
}

export function clearAdminKey(): void {
  try {
    localStorage.removeItem(ADMIN_KEY);
  } catch {
    /* storage unavailable */
  }
}

interface Body {
  json?: unknown;
  text?: string;
  contentType?: string;
}

export async function adminRequest<T>(method: string, path: string, body: Body = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", "X-Admin-Key": getAdminKey() ?? "" };
  const init: RequestInit = { method, headers };
  if (body.json !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body.json);
  } else if (body.text !== undefined) {
    headers["Content-Type"] = body.contentType ?? "text/plain";
    init.body = body.text;
  }
  const res = await fetch(`${API_BASE}/admin${path}`, init);
  if (!res.ok) throw await adminError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Like parseError, but spells out FastAPI's request-validation list ({"detail": [{loc, msg}]}). */
async function adminError(res: Response): Promise<ApiError> {
  const err = await parseError(res.clone());
  if (res.status !== 422 || err.code !== "http_422") return err;
  try {
    const body = (await res.json()) as { detail?: { loc?: unknown[]; msg?: string }[] };
    if (Array.isArray(body.detail)) {
      const text = body.detail.map((d) => `${(d.loc ?? []).slice(1).join(".") || "body"}: ${d.msg}`).join("; ");
      return new ApiError(422, "invalid", text);
    }
  } catch {
    /* fall through */
  }
  return err;
}

export interface PromptFilter {
  status?: PromptStatus | "";
  q?: string;
}

function query(filter: object): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : "";
}

export const adminApi = {
  prompts: (filter: PromptFilter = {}) => adminRequest<AdminPromptSummary[]>("GET", `/prompts${query(filter)}`),
  prompt: (id: number) => adminRequest<AdminPrompt>("GET", `/prompts/${id}`),
  createPrompt: (data: AdminPromptIn) => adminRequest<AdminPrompt>("POST", "/prompts", { json: data }),
  updatePrompt: (id: number, data: Partial<AdminPromptIn>) =>
    adminRequest<AdminPrompt>("PATCH", `/prompts/${id}`, { json: data }),
  deletePrompt: (id: number) => adminRequest<void>("DELETE", `/prompts/${id}`),
  createAnswer: (promptId: number, data: AdminAnswerIn) =>
    adminRequest<AdminAnswer>("POST", `/prompts/${promptId}/answers`, { json: data }),
  updateAnswer: (id: number, data: Partial<AdminAnswerIn>) =>
    adminRequest<AdminAnswer>("PATCH", `/answers/${id}`, { json: data }),
  deleteAnswer: (id: number) => adminRequest<void>("DELETE", `/answers/${id}`),
  previewSheet: (promptId: number, url: string) =>
    adminRequest<SheetPreview>("POST", `/prompts/${promptId}/answers/sheet/preview`, { json: { url } }),
  applySheet: (promptId: number, rows: SheetApplyRow[]) =>
    adminRequest<SheetApplyResult>("POST", `/prompts/${promptId}/answers/sheet/apply`, { json: { rows } }),
  schedule: (range: { from?: string; to?: string } = {}) =>
    adminRequest<Schedule>("GET", `/schedule${query(range)}`),
  setDay: (date: string, promptIds: number[]) =>
    adminRequest<Schedule>("PUT", `/schedule/${date}`, { json: { prompt_ids: promptIds } }),
  clearDay: (date: string) => adminRequest<void>("DELETE", `/schedule/${date}`),
  importCsv: (promptId: number, csv: string, dryRun: boolean) =>
    adminRequest<AnswerCsvResult>("POST", `/prompts/${promptId}/answers/import?dry_run=${dryRun}`, {
      text: csv,
      contentType: "text/csv",
    }),
};

export type AdminApi = typeof adminApi;
