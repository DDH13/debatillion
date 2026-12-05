import type { PlayerCreated } from "./types";

export const TOKEN_KEY = "debatillion.token";
export const API_BASE = "/v1";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public detail: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(detail || code);
    this.name = "ApiError";
  }
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (body && typeof body === "object") {
    const { error, detail, ...extra } = body as Record<string, unknown>;
    const text = typeof detail === "string" ? detail : res.statusText || `HTTP ${res.status}`;
    if (typeof error === "string") return new ApiError(res.status, error, text, extra);
    return new ApiError(res.status, `http_${res.status}`, text);
  }
  return new ApiError(res.status, `http_${res.status}`, res.statusText || `HTTP ${res.status}`);
}

let creating: Promise<string> | null = null;

/** Create a fresh anonymous player. Concurrent callers share one request. */
async function createPlayer(): Promise<string> {
  if (!creating) {
    creating = (async () => {
      const res = await fetch(`${API_BASE}/players`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) throw await parseError(res);
      const data = (await res.json()) as PlayerCreated;
      localStorage.setItem(TOKEN_KEY, data.token);
      return data.token;
    })().finally(() => {
      creating = null;
    });
  }
  return creating;
}

async function send(method: string, path: string, token: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return fetch(`${API_BASE}${path}`, init);
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = readToken() ?? (await createPlayer());
  let res = await send(method, path, token, body);
  if (res.status === 401) {
    // The token is unknown (DB reset, cleared server): start over as a new player, once.
    token = await createPlayer();
    res = await send(method, path, token, body);
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
