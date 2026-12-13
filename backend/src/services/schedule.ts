/**
 * The admin's view of the daily schedule: which prompts each day's round holds, and
 * hand-picking them. A day can be changed while nobody has started its round and it
 * isn't in the past; after that its prompts are what players saw, so they stay.
 *
 * Round numbers (#N, used in links and share text) follow the dates: after any change,
 * the changeable rounds are renumbered by date after the highest fixed one. Nobody has
 * played those, so no number anyone has seen moves.
 */
import { addDays } from "./clock";
import { GameError } from "./errors";
import { all, isUniqueViolation, jsonList, one, q } from "../db";
import { ROUND_SIZE } from "./rounds";

export interface ScheduledPrompt {
  position: number;
  prompt_id: number;
  text: string;
  status: string;
}

export interface ScheduledDay {
  date: string;
  round_id: number | null;
  number: number | null;
  /** Plays started on this round. */
  plays: number;
  /** Not in the past and nobody has started it. */
  editable: boolean;
  prompts: ScheduledPrompt[];
}

export interface Schedule {
  today: string;
  days: ScheduledDay[];
  /** Every daily date each prompt was or is scheduled on, oldest first. */
  prompt_days: Record<string, string[]>;
}

/** Rounds nobody can see the number of yet: today or later, and not started. */
const OPEN = `kind = 'daily' AND round_date >= ?1 AND NOT EXISTS (SELECT 1 FROM plays p WHERE p.round_id = rounds.id)`;

/** Renumber the open rounds by date, after every other round. Two statements, for the unique index. */
function renumber(db: D1Database, today: string): D1PreparedStatement[] {
  return [
    q(db, `UPDATE rounds SET number = -id WHERE ${OPEN}`, today),
    q(
      db,
      `UPDATE rounds SET number = x.n
         FROM (SELECT id,
                      (SELECT coalesce(max(number), 0) FROM rounds WHERE kind = 'daily' AND number > 0)
                        + row_number() OVER (ORDER BY round_date) AS n
                 FROM rounds WHERE kind = 'daily' AND number < 0) AS x
        WHERE rounds.id = x.id`,
    ),
  ];
}

export async function getSchedule(db: D1Database, today: string, from: string, to: string): Promise<Schedule> {
  const [rounds, prompts, usage] = await db.batch([
    q(
      db,
      `SELECT r.id, r.number, r.round_date, (SELECT count(*) FROM plays p WHERE p.round_id = r.id) AS plays
         FROM rounds r WHERE r.kind = 'daily' AND r.round_date BETWEEN ? AND ?`,
      from,
      to,
    ),
    q(
      db,
      `SELECT r.round_date, rp.position, rp.prompt_id, p.text, p.status
         FROM round_prompts rp JOIN rounds r ON r.id = rp.round_id JOIN prompts p ON p.id = rp.prompt_id
        WHERE r.kind = 'daily' AND r.round_date BETWEEN ? AND ?
        ORDER BY rp.position`,
      from,
      to,
    ),
    q(
      db,
      `SELECT rp.prompt_id, r.round_date FROM round_prompts rp JOIN rounds r ON r.id = rp.round_id
        WHERE r.kind = 'daily' ORDER BY r.round_date`,
    ),
  ]);
  const byDate = new Map(
    (rounds.results as { id: number; number: number; round_date: string; plays: number }[]).map((r) => [r.round_date, r]),
  );
  const promptsByDate = new Map<string, ScheduledPrompt[]>();
  for (const p of prompts.results as (ScheduledPrompt & { round_date: string })[]) {
    const { round_date, ...rest } = p;
    const list = promptsByDate.get(round_date) ?? [];
    list.push(rest);
    promptsByDate.set(round_date, list);
  }
  const days: ScheduledDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const r = byDate.get(day);
    days.push({
      date: day,
      round_id: r?.id ?? null,
      number: r?.number ?? null,
      plays: r?.plays ?? 0,
      editable: day >= today && !r?.plays,
      prompts: promptsByDate.get(day) ?? [],
    });
  }
  const prompt_days: Record<string, string[]> = {};
  for (const u of usage.results as { prompt_id: number; round_date: string }[]) {
    (prompt_days[u.prompt_id] ??= []).push(u.round_date);
  }
  return { today, days, prompt_days };
}

function locked(day: string, today: string): GameError {
  return day < today
    ? new GameError(409, "round_locked", `${day} is in the past; its round can't change`)
    : new GameError(409, "round_locked", `Players have started the round for ${day}; its prompts can't change`);
}

async function checkOpen(db: D1Database, today: string, day: string): Promise<{ id: number } | null> {
  if (day < today) throw locked(day, today);
  const round = await one<{ id: number; plays: number }>(
    db,
    `SELECT id, (SELECT count(*) FROM plays p WHERE p.round_id = rounds.id) AS plays
       FROM rounds WHERE kind = 'daily' AND round_date = ?`,
    day,
  );
  if (round?.plays) throw locked(day, today);
  return round;
}

/** Make `day`'s round exactly these prompts, in this order (creating the round if needed). */
export async function setDay(db: D1Database, today: string, day: string, promptIds: number[], retried = false): Promise<void> {
  if (promptIds.length < 1 || promptIds.length > ROUND_SIZE) {
    throw new GameError(422, "invalid_round", `A round has 1 to ${ROUND_SIZE} prompts`);
  }
  if (new Set(promptIds).size !== promptIds.length) {
    throw new GameError(422, "invalid_round", "A prompt can only appear once in a round");
  }
  const found = await all<{ id: number; text: string; status: string }>(
    db,
    "SELECT id, text, status FROM prompts WHERE id IN (SELECT value FROM json_each(?))",
    jsonList(promptIds),
  );
  const missing = promptIds.filter((id) => !found.some((p) => p.id === id));
  if (missing.length) throw new GameError(422, "invalid_round", `No prompt with id ${missing.join(", ")}`);
  const notReady = found.filter((p) => p.status !== "approved");
  if (notReady.length) {
    throw new GameError(
      422,
      "invalid_round",
      `Only approved prompts can be scheduled: ${notReady.map((p) => `'${p.text}' is ${p.status}`).join("; ")}`,
    );
  }

  const round = await checkOpen(db, today, day);
  const ROUND = `(SELECT id FROM rounds WHERE kind = 'daily' AND round_date = ?)`;
  const NOT_STARTED = `NOT EXISTS (SELECT 1 FROM plays p WHERE p.round_id = ${ROUND})`;
  const stmts: D1PreparedStatement[] = [];
  if (!round) {
    stmts.push(
      q(
        db,
        `INSERT INTO rounds (kind, number, round_date)
         VALUES ('daily', (SELECT coalesce(max(number), 0) + 1 FROM rounds WHERE kind = 'daily'), ?)`,
        day,
      ),
    );
  }
  // Both conditional: if a play starts in between, they change nothing.
  stmts.push(q(db, `DELETE FROM round_prompts WHERE round_id = ${ROUND} AND ${NOT_STARTED}`, day, day));
  const insertAt = stmts.length;
  stmts.push(
    q(
      db,
      `INSERT INTO round_prompts (round_id, position, prompt_id, gem_answer_id)
       SELECT ${ROUND}, j.key + 1, j.value,
              (SELECT min(a.id) FROM answers a WHERE a.prompt_id = j.value AND a.is_gem = 1)
         FROM json_each(?) j
        WHERE ${NOT_STARTED}`,
      day,
      jsonList(promptIds),
      day,
    ),
  );
  stmts.push(...renumber(db, today));
  let results: D1Result[];
  try {
    results = await db.batch(stmts);
  } catch (err) {
    // The nightly job or a player created the round in between: replace that one.
    if (!retried && isUniqueViolation(err)) return setDay(db, today, day, promptIds, true);
    throw err;
  }
  if (results[insertAt].meta.changes !== promptIds.length) throw locked(day, today);
}

/**
 * Remove `day`'s round. If the day is within the scheduling window it is filled again
 * automatically (by the nightly job, or when a player opens it) with unused prompts.
 */
export async function clearDay(db: D1Database, today: string, day: string): Promise<void> {
  const round = await checkOpen(db, today, day);
  if (!round) return;
  const NOT_STARTED = `NOT EXISTS (SELECT 1 FROM plays p WHERE p.round_id = ?)`;
  const results = await db.batch([
    q(db, `DELETE FROM round_prompts WHERE round_id = ? AND ${NOT_STARTED}`, round.id, round.id),
    q(db, `DELETE FROM rounds WHERE id = ? AND ${NOT_STARTED}`, round.id, round.id),
    ...renumber(db, today),
  ]);
  if (results[1].meta.changes !== 1) throw locked(day, today);
}
