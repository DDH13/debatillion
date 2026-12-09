/** Creating and describing rounds: the scheduled dailies. */
import { addDays } from "./clock";
import { GameError, notFound } from "./errors";
import { all, isUniqueViolation, jsonList, one, q, type RoundKind, type RoundRow } from "../db";

export const ROUND_SIZE = 7;

/** round_out needs a player for the "played" flag; admins see rounds as nobody's. */
export const NOBODY = "00000000-0000-0000-0000-000000000000";

export interface RoundOut {
  id: number;
  kind: RoundKind;
  number: number | null;
  round_date: string | null;
  prompt_count: number;
  played: boolean;
  play_id: string | null;
  finished: boolean;
}

interface RoundOutRow {
  id: number;
  kind: RoundKind;
  number: number | null;
  round_date: string | null;
  prompt_count: number;
  play_id: string | null;
  play_finished_at: string | null;
}

/** `?1` is the player whose play the "played" flags describe. Append WHERE/ORDER clauses. */
export const ROUND_OUT_SELECT = `
  SELECT r.id, r.kind, r.number, r.round_date,
         (SELECT count(*) FROM round_prompts rp WHERE rp.round_id = r.id) AS prompt_count,
         pl.id AS play_id, pl.finished_at AS play_finished_at
    FROM rounds r
    LEFT JOIN plays pl ON pl.round_id = r.id AND pl.player_id = ?1`;

export function toRoundOut(row: RoundOutRow): RoundOut {
  return {
    id: row.id,
    kind: row.kind,
    number: row.number,
    round_date: row.round_date,
    prompt_count: row.prompt_count,
    played: row.play_id !== null,
    play_id: row.play_id,
    finished: row.play_finished_at !== null,
  };
}

export function roundOutStmt(db: D1Database, roundId: number, playerId: string): D1PreparedStatement {
  return q(db, `${ROUND_OUT_SELECT} WHERE r.id = ?2`, playerId, roundId);
}

export async function roundOut(db: D1Database, roundId: number, playerId: string): Promise<RoundOut> {
  const row = await roundOutStmt(db, roundId, playerId).first<RoundOutRow>();
  if (!row) throw notFound("Round");
  return toRoundOut(row);
}

export async function roundsOut(
  db: D1Database,
  playerId: string,
  tail: string,
  ...params: (string | number)[]
): Promise<RoundOut[]> {
  return (await all<RoundOutRow>(db, `${ROUND_OUT_SELECT} ${tail}`, playerId, ...params)).map(toRoundOut);
}

export async function getDailyRound(db: D1Database, day: string): Promise<RoundRow | null> {
  return one<RoundRow>(db, "SELECT * FROM rounds WHERE kind = 'daily' AND round_date = ?", day);
}

/**
 * The round inserted earlier in the same batch. A batch is one transaction and ids
 * only grow (AUTOINCREMENT), so nothing else can be the newest round.
 */
const NEW_ROUND = "(SELECT max(id) FROM rounds)";

/**
 * Insert the round's prompts in the same batch as the round. Each prompt's gem is its
 * curator-marked answer (lowest id if several).
 */
function insertRoundPrompts(db: D1Database, roundIdSql: string, promptIds: number[]): D1PreparedStatement {
  return q(
    db,
    `INSERT INTO round_prompts (round_id, position, prompt_id, gem_answer_id)
     SELECT ${roundIdSql}, j.key + 1, j.value,
            (SELECT min(a.id) FROM answers a WHERE a.prompt_id = j.value AND a.is_gem = 1)
       FROM json_each(?) j`,
    jsonList(promptIds),
  );
}

export class NotEnoughPrompts extends Error {}

/** Pick 7 approved prompts that have never been in a daily, preferring ones never used anywhere. */
export async function createDailyRound(db: D1Database, day: string): Promise<RoundRow> {
  const picked = await all<{ id: number }>(
    db,
    `SELECT id FROM prompts
      WHERE status = 'approved'
        AND id NOT IN (SELECT rp.prompt_id FROM round_prompts rp JOIN rounds r ON r.id = rp.round_id
                        WHERE r.kind = 'daily')
      ORDER BY id IN (SELECT prompt_id FROM round_prompts), random()
      LIMIT ?`,
    ROUND_SIZE,
  );
  if (picked.length < ROUND_SIZE) {
    throw new NotEnoughPrompts(`only ${picked.length} unused approved prompts left for ${day}`);
  }
  await db.batch([
    q(
      db,
      `INSERT INTO rounds (kind, number, round_date)
       VALUES ('daily', (SELECT coalesce(max(number), 0) + 1 FROM rounds WHERE kind = 'daily'), ?)`,
      day,
    ),
    insertRoundPrompts(db, NEW_ROUND, picked.map((p) => p.id)),
  ]);
  return (await getDailyRound(db, day))!;
}

/** The daily for `day`, created on demand if the scheduler hasn't made it. */
export async function ensureDailyRound(db: D1Database, day: string): Promise<RoundRow> {
  const existing = await getDailyRound(db, day);
  if (existing) return existing;
  try {
    return await createDailyRound(db, day);
  } catch (err) {
    if (isUniqueViolation(err)) {
      // Another request created it concurrently.
      const raced = await getDailyRound(db, day);
      if (raced) return raced;
    }
    if (err instanceof NotEnoughPrompts) {
      throw new GameError(503, "no_round", "No round is scheduled for today");
    }
    throw err;
  }
}

/** Create dailies for `days` consecutive dates that don't exist yet. */
export async function scheduleDailyRounds(
  db: D1Database,
  start: string,
  days: number,
): Promise<{ created: RoundRow[]; warning: string | null }> {
  const created: RoundRow[] = [];
  for (let offset = 0; offset < days; offset++) {
    const day = addDays(start, offset);
    if (await getDailyRound(db, day)) continue;
    try {
      created.push(await createDailyRound(db, day));
    } catch (err) {
      if (err instanceof NotEnoughPrompts) return { created, warning: err.message };
      if (!isUniqueViolation(err)) throw err; // created concurrently: fine
    }
  }
  return { created, warning: null };
}
