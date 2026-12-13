import { env } from "cloudflare:test";
import { beforeEach } from "vitest";
import { createApp } from "../src/app";
import { FakeClock } from "../src/services/clock";
import { importContent } from "../src/services/importer";

export const START = "2026-03-10T12:00:00.000Z";
export const ADMIN = { "X-Admin-Key": "test-admin" };

const TABLES = [
  "play_answers",
  "plays",
  "round_prompts",
  "rounds",
  "answer_stats",
  "prompt_stats",
  "answer_aliases",
  "answers",
  "prompts",
  "player_stats",
  "players",
];

/** Empty every table and restart ids, like the Python suite's TRUNCATE ... RESTART IDENTITY. */
export async function resetDb(): Promise<void> {
  await env.DB.batch([
    ...TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    env.DB.prepare("DELETE FROM sqlite_sequence"),
  ]);
}

export interface Res {
  status: number;
  body: any;
}

interface CallOptions {
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
  params?: Record<string, string>;
}

/**
 * An HTTP client against the app with a FakeClock (starts 2026-03-10 12:00 UTC). Outbound
 * fetches are answered from `sheets` (URL -> response); any other URL fails the call.
 */
export function makeClient() {
  const clock = new FakeClock(START);
  const sheets = new Map<string, () => Response>();
  const app = createApp({
    clock,
    fetch: async (url) => {
      const respond = sheets.get(url);
      if (!respond) throw new Error(`no network in tests: ${url}`);
      return respond();
    },
  });
  const call = async (method: string, path: string, opts: CallOptions = {}): Promise<Res> => {
    const qs = opts.params ? `?${new URLSearchParams(opts.params)}` : "";
    const headers: Record<string, string> = { ...opts.headers };
    let body = opts.body;
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.json);
    }
    const res = await app.request(`/v1${path}${qs}`, { method, headers, body }, env);
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return {
    clock,
    sheets,
    get: (path: string, opts?: CallOptions) => call("GET", path, opts),
    post: (path: string, opts?: CallOptions) => call("POST", path, opts),
    patch: (path: string, opts?: CallOptions) => call("PATCH", path, opts),
    put: (path: string, opts?: CallOptions) => call("PUT", path, opts),
    delete: (path: string, opts?: CallOptions) => call("DELETE", path, opts),
  };
}

export type Client = ReturnType<typeof makeClient>;

export async function newPlayer(client: Client): Promise<Record<string, string>> {
  const r = await client.post("/players", { json: {} });
  if (r.status !== 201) throw new Error(`create player: ${r.status} ${JSON.stringify(r.body)}`);
  return { Authorization: `Bearer ${r.body.token}` };
}

export const FALLACIES = [
  { text: "Straw man", aliases: ["strawman"], prior: 10 },
  { text: "Ad hominem", prior: 8 },
  { text: "Red herring", prior: 5, gem: true },
  { text: "Slippery slope", prior: 3 },
  { text: "Tu quoque", aliases: ["whataboutism"], prior: 1 },
];

/** Twenty-two interchangeable prompts with the same answers, so tests don't care which prompt is served. */
export const TEST_CONTENT = {
  prompts: [
    ...Array.from({ length: 22 }, (_, i) => ({
      text: `Test prompt ${i + 1}`,
      rules: "test",
      answers: FALLACIES,
    })),
    { text: "Draft prompt", status: "draft", answers: FALLACIES },
  ],
};

export async function loadContent(data: Record<string, unknown> = TEST_CONTENT): Promise<void> {
  await importContent(env.DB, data);
}

/** Per-test setup: an empty database and a fresh client (and optionally the test content). */
export function useClient({ content = false } = {}): { current: Client } {
  const holder = {} as { current: Client };
  beforeEach(async () => {
    await resetDb();
    if (content) await loadContent();
    holder.current = makeClient();
  });
  return holder;
}

export async function startToday(client: Client, headers: Record<string, string>) {
  const today = (await client.get("/rounds/today", { headers })).body;
  const r = await client.post(`/rounds/${today.id}/plays`, { headers });
  if (r.status !== 201) throw new Error(`start play: ${r.status} ${JSON.stringify(r.body)}`);
  return { today, started: r.body };
}
