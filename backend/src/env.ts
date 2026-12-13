import type { Clock, Timing } from "./services/clock";

/** Bindings and vars from wrangler.jsonc (ADMIN_KEY is a secret / .dev.vars). */
export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  ADMIN_KEY?: string;
  ANSWER_SECONDS?: string;
  GRACE_SECONDS?: string;
  FUZZY_THRESHOLD?: string;
}

export interface Config extends Timing {
  fuzzyThreshold: number;
  /** Empty means the admin API is disabled. */
  adminKey: string;
}

function num(value: string | undefined, fallback: number): number {
  const n = value === undefined || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env: Env): Config {
  return {
    answerSeconds: num(env.ANSWER_SECONDS, 25),
    graceSeconds: num(env.GRACE_SECONDS, 2),
    fuzzyThreshold: num(env.FUZZY_THRESHOLD, 0.55),
    adminKey: env.ADMIN_KEY ?? "",
  };
}

/** What every service call needs: the database, the clock, and settings. */
export interface Ctx {
  db: D1Database;
  clock: Clock;
  cfg: Config;
  /** Outbound HTTP (reading Google Sheets). Tests pass a fake. */
  fetch: (url: string) => Promise<Response>;
}
