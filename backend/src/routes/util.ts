import type { Context, MiddlewareHandler } from "hono";
import type { z } from "zod/mini";
import type { Ctx, Env } from "../env";
import { HttpError } from "../services/errors";
import { touchPlayer } from "../services/players";

export type AppEnv = { Bindings: Env; Variables: { ctx: Ctx; playerId: string } };
export type C = Context<AppEnv>;

/** A request validation failure, shaped like FastAPI's: `{"detail": [{loc, msg, type}]}`. */
const invalid = (loc: (string | number)[], msg: string, type: string) => new HttpError(422, [{ type, loc, msg }]);

export function intParam(c: C, name: string): number {
  const raw = c.req.param(name) ?? "";
  if (!/^[+-]?\d+$/.test(raw)) throw invalid(["path", name], "Input should be a valid integer", "int_parsing");
  return Number(raw);
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** A UUID path parameter in its canonical lowercase hyphenated form. */
export function uuidParam(c: C, name: string): string {
  const raw = c.req.param(name) ?? "";
  if (!UUID.test(raw)) throw invalid(["path", name], "Input should be a valid UUID", "uuid_parsing");
  const hex = raw.replace(/-/g, "").toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function intQuery(c: C, name: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = c.req.query(name);
  if (raw === undefined) return fallback;
  if (!/^[+-]?\d+$/.test(raw)) throw invalid(["query", name], "Input should be a valid integer", "int_parsing");
  const n = Number(raw);
  if (n < min) throw invalid(["query", name], `Input should be greater than or equal to ${min}`, "greater_than_equal");
  if (n > max) throw invalid(["query", name], `Input should be less than or equal to ${max}`, "less_than_equal");
  return n;
}

export function boolQuery(c: C, name: string, fallback: boolean): boolean {
  const raw = c.req.query(name);
  if (raw === undefined) return fallback;
  const v = raw.toLowerCase();
  if (["true", "1", "yes", "on", "t", "y"].includes(v)) return true;
  if (["false", "0", "no", "off", "f", "n"].includes(v)) return false;
  throw invalid(["query", name], "Input should be a valid boolean", "bool_parsing");
}

/** Parse and validate a JSON body. With `optional`, an empty body gives null. */
export async function jsonBody<T extends z.ZodMiniType>(c: C, schema: T, optional = false): Promise<z.infer<T> | null> {
  const text = await c.req.text();
  if (!text.trim()) {
    if (optional) return null;
    throw invalid(["body"], "Field required", "missing");
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid(["body"], "JSON decode error", "json_invalid");
  }
  if (optional && data === null) return null;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new HttpError(
      422,
      parsed.error.issues.map((i: z.core.$ZodIssue) => ({ type: i.code, loc: ["body", ...i.path.map(String)], msg: i.message })),
    );
  }
  return parsed.data;
}

/** Bearer-token auth: sets `playerId` or answers 401 with FastAPI's exact messages. */
export const requirePlayer: MiddlewareHandler<AppEnv> = async (c, next) => {
  const match = /^bearer\s+(\S+)\s*$/i.exec(c.req.header("Authorization") ?? "");
  if (!match) throw new HttpError(401, "Missing bearer token");
  const ctx = c.get("ctx");
  const playerId = await touchPlayer(ctx.db, ctx.clock, match[1]);
  if (!playerId) throw new HttpError(401, "Unknown token");
  c.set("playerId", playerId);
  await next();
};

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = [enc.encode(a), enc.encode(b)];
  if (x.byteLength !== y.byteLength) return false;
  return crypto.subtle.timingSafeEqual(x, y);
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const expected = c.get("ctx").cfg.adminKey;
  const given = c.req.header("X-Admin-Key");
  if (!expected || !given || !(await sameSecret(given, expected))) throw new HttpError(403, "Admin key required");
  await next();
};
