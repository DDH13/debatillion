/**
 * Thin helpers over the D1 binding.
 *
 * D1 has no interactive transactions. A request reads what it needs, decides in
 * code, then sends every write in one `db.batch([...])`, which runs as a single
 * atomic transaction. Writes that race with other requests are conditional
 * (`... WHERE outcome = 'pending'`, `... WHERE finished_at IS NULL`, unique keys),
 * and the caller checks `meta.changes` to see whether it won.
 */

type Param = string | number | null | boolean;

export const q = (db: D1Database, sql: string, ...params: Param[]): D1PreparedStatement =>
  db.prepare(sql).bind(...params.map(bindable));

function bindable(value: Param): string | number | null {
  return typeof value === "boolean" ? (value ? 1 : 0) : value;
}

export async function one<T>(db: D1Database, sql: string, ...params: Param[]): Promise<T | null> {
  return (await q(db, sql, ...params).first<T>()) ?? null;
}

export async function all<T>(db: D1Database, sql: string, ...params: Param[]): Promise<T[]> {
  return (await q(db, sql, ...params).all<T>()).results;
}

export async function run(db: D1Database, sql: string, ...params: Param[]): Promise<D1Result> {
  return q(db, sql, ...params).run();
}

/** Rows of the batch statement at `index`. */
export const rows = <T>(results: D1Result[], index: number): T[] => results[index].results as T[];

/** Pass a list into SQL as one parameter: `... IN (SELECT value FROM json_each(?))`. */
export const jsonList = (values: readonly unknown[]): string => JSON.stringify(values);

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

export const bool = (v: unknown): boolean => v === 1 || v === true;

// --------------------------------------------------------------------------- row types

export type RoundKind = "daily" | "pack" | "unlimited" | "archive";
export type Outcome = "pending" | "answered" | "passed" | "timed_out";
export type PromptStatus = "draft" | "approved" | "retired";

export interface RoundRow {
  id: number;
  kind: RoundKind;
  number: number | null;
  round_date: string | null;
  pack_id: number | null;
}

export interface PlayRow {
  id: string;
  player_id: string;
  round_id: number;
  counts_for_streak: number;
  started_at: string;
  finished_at: string | null;
  total_points: number;
  final_total_points: number | null;
}

export interface PlayAnswerRow {
  id: number;
  play_id: string;
  position: number;
  prompt_id: number;
  served_at: string;
  outcome: Outcome;
  answer_id: number | null;
  raw_text: string | null;
  submitted_at: string | null;
  tier: string | null;
  points: number | null;
  provisional: number;
  final_tier: string | null;
  final_points: number | null;
}

export interface RoundPromptRow {
  round_id: number;
  position: number;
  prompt_id: number;
  gem_answer_id: number | null;
}

export interface PlayerStatsRow {
  player_id: string;
  current_streak: number;
  best_streak: number;
  last_daily_date: string | null;
  rounds_played: number;
  total_points: number;
  best_points: number;
}
