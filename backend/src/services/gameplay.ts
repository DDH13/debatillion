/**
 * The play flow: start, serve, answer, pass, finish, results.
 *
 * Concurrency: the Postgres version took a row lock on the play for every mutation.
 * On D1 each state change is a conditional write instead. Only a still-pending
 * play_answer can be resolved, only an unfinished play can be finished, and a
 * position can only be served once (unique key). The loser of a race sees
 * `meta.changes === 0` and gets the same 409 the lock used to produce.
 */
import type { Ctx } from "../env";
import {
  bool,
  isUniqueViolation,
  one,
  q,
  rows,
  type Outcome,
  type PlayAnswerRow,
  type PlayerStatsRow,
  type PlayRow,
  type RoundPromptRow,
  type RoundRow,
} from "../db";
import { deadline, iso, isExpired, secondsRemaining, type Timing } from "./clock";
import { GameError, notFound, pyRound } from "./errors";
import { matchAnswer } from "./matching";
import { refreshPlayerTotals } from "./players";
import { roundOutStmt, toRoundOut, type RoundOut } from "./rounds";
import { scoreAnswer, TIERS_BY_KEY } from "./scoring";
import { shareText } from "./share";
import { applyDailyFinish, displayedStreak } from "./streaks";

const TOP_N = 5;

// --------------------------------------------------------------------------- rounds

/** A daily round that is today's or in the archive (future rounds are hidden). */
export async function getVisibleRound(db: D1Database, roundId: number, today: string): Promise<RoundRow> {
  const round = await one<RoundRow>(db, "SELECT * FROM rounds WHERE id = ?", roundId);
  if (!round || round.kind !== "daily" || round.round_date === null || round.round_date > today) {
    throw notFound("Round");
  }
  return round;
}

/** Start a play. Today's daily counts for the streak; archive and ad-hoc rounds don't. */
export async function startPlay(
  ctx: Ctx,
  playerId: string,
  round: RoundRow,
  today: string,
): Promise<{ playId: string; countsForStreak: boolean }> {
  const existing = await one<{ id: string }>(
    ctx.db,
    "SELECT id FROM plays WHERE round_id = ? AND player_id = ?",
    round.id,
    playerId,
  );
  if (existing) {
    throw new GameError(409, "already_played", "You have already played this round", { play_id: existing.id });
  }
  const countsForStreak = round.kind === "daily" && round.round_date === today;
  const playId = crypto.randomUUID();
  try {
    await q(
      ctx.db,
      "INSERT INTO plays (id, player_id, round_id, counts_for_streak, started_at) VALUES (?, ?, ?, ?, ?)",
      playId,
      playerId,
      round.id,
      countsForStreak,
      iso(ctx.clock.now()),
    ).run();
  } catch (err) {
    if (isUniqueViolation(err)) throw new GameError(409, "already_played", "You have already played this round");
    throw err;
  }
  return { playId, countsForStreak };
}

// --------------------------------------------------------------------------- the clock-driven prompt flow

async function loadPlay(db: D1Database, playerId: string, playId: string): Promise<PlayRow> {
  const play = await one<PlayRow>(db, "SELECT * FROM plays WHERE id = ? AND player_id = ?", playId, playerId);
  if (!play) throw notFound("Play");
  return play;
}

function requireOpen(play: { finished_at: string | null }): void {
  if (play.finished_at !== null) throw new GameError(409, "play_finished", "This play is already finished");
}

const roundPromptsStmt = (db: D1Database, roundId: number) =>
  q(db, "SELECT * FROM round_prompts WHERE round_id = ? ORDER BY position", roundId);

const playAnswersStmt = (db: D1Database, playId: string) =>
  q(db, "SELECT * FROM play_answers WHERE play_id = ?", playId);

const byPosition = (list: PlayAnswerRow[]) => new Map(list.map((pa) => [pa.position, pa]));

/** Lazily time out an overdue pending answer: mutates `pa` and returns the write, if any. */
function expireIfDue(db: D1Database, pa: PlayAnswerRow, now: Date, t: Timing): D1PreparedStatement | null {
  if (pa.outcome === "pending" && isExpired(pa.served_at, now, t)) {
    pa.outcome = "timed_out";
    pa.points = 0;
    return q(db, "UPDATE play_answers SET outcome = 'timed_out', points = 0 WHERE id = ? AND outcome = 'pending'", pa.id);
  }
  return null;
}

export interface ServedPrompt {
  position: number;
  prompt_count: number;
  text: string;
  rules_note: string | null;
  served_at: string;
  deadline: string;
  seconds_remaining: number;
  outcome: Outcome;
}

/** Reveal a prompt and start its clock. Re-serving returns the original clock, never a fresh one. */
export async function servePrompt(ctx: Ctx, playerId: string, playId: string, position: number): Promise<ServedPrompt> {
  const { db, cfg } = ctx;
  const play = await loadPlay(db, playerId, playId);
  requireOpen(play);
  const [rpRes, paRes] = await db.batch([roundPromptsStmt(db, play.round_id), playAnswersStmt(db, play.id)]);
  const roundPrompts = rows<RoundPromptRow>([rpRes], 0);
  if (!(position >= 1 && position <= roundPrompts.length)) throw notFound("Prompt position");
  const answers = byPosition(rows<PlayAnswerRow>([paRes], 0));
  const now = ctx.clock.now();
  const writes: D1PreparedStatement[] = [];

  for (let earlier = 1; earlier < position; earlier++) {
    const pa = answers.get(earlier);
    if (!pa) throw new GameError(409, "out_of_order", `Prompt ${earlier} must be served first`);
    const expire = expireIfDue(db, pa, now, cfg);
    if (expire) writes.push(expire);
    if (pa.outcome === "pending") throw new GameError(409, "prompt_open", `Prompt ${earlier} is still open`);
  }

  const existing = answers.get(position);
  if (!existing) {
    // If two serves race, the unique (play_id, position) key keeps the first clock.
    writes.push(
      q(
        db,
        `INSERT INTO play_answers (play_id, position, prompt_id, served_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (play_id, position) DO NOTHING`,
        play.id,
        position,
        roundPrompts[position - 1].prompt_id,
        iso(now),
      ),
    );
  } else {
    const expire = expireIfDue(db, existing, now, cfg);
    if (expire) writes.push(expire);
  }
  writes.push(
    q(
      db,
      `SELECT pa.served_at, pa.outcome, p.text, p.rules_note
         FROM play_answers pa JOIN prompts p ON p.id = pa.prompt_id
        WHERE pa.play_id = ? AND pa.position = ?`,
      play.id,
      position,
    ),
  );
  const results = await db.batch(writes);
  const row = rows<{ served_at: string; outcome: Outcome; text: string; rules_note: string | null }>(
    results,
    results.length - 1,
  )[0];
  return {
    position,
    prompt_count: roundPrompts.length,
    text: row.text,
    rules_note: row.rules_note,
    served_at: row.served_at,
    deadline: iso(deadline(row.served_at, cfg)),
    seconds_remaining: row.outcome === "pending" ? secondsRemaining(row.served_at, now, cfg) : 0,
    outcome: row.outcome,
  };
}

/** The play (must be open) and its served, still-pending answer at `position`. */
async function openPlayAnswer(db: D1Database, playerId: string, playId: string, position: number) {
  const row = await one<PlayAnswerRow & { play_finished_at: string | null; pa_id: number | null }>(
    db,
    `SELECT pl.finished_at AS play_finished_at, pa.id AS pa_id, pa.*
       FROM plays pl LEFT JOIN play_answers pa ON pa.play_id = pl.id AND pa.position = ?
      WHERE pl.id = ? AND pl.player_id = ?`,
    position,
    playId,
    playerId,
  );
  if (!row) throw notFound("Play");
  requireOpen({ finished_at: row.play_finished_at });
  if (row.pa_id === null) throw new GameError(409, "not_served", "This prompt has not been served yet");
  if (row.outcome !== "pending") throw alreadyResolved(row.outcome);
  return row as PlayAnswerRow;
}

const alreadyResolved = (outcome: Outcome) =>
  new GameError(409, "already_resolved", "This prompt is already resolved", { outcome });

/** A conditional resolve lost a race: report what the winner recorded. */
async function lostRace(db: D1Database, paId: number): Promise<GameError> {
  const row = await one<{ outcome: Outcome }>(db, "SELECT outcome FROM play_answers WHERE id = ?", paId);
  return alreadyResolved(row?.outcome ?? "pending");
}

export interface AnswerOut {
  status: "accepted" | "suggestion" | "rejected" | "timed_out";
  seconds_remaining: number;
  answer: string | null;
  tier: string | null;
  tier_label: string | null;
  points: number | null;
  provisional: boolean | null;
  suggestion_answer_id: number | null;
  suggestion: string | null;
}

const answerOut = (fields: Partial<AnswerOut> & Pick<AnswerOut, "status">): AnswerOut => ({
  seconds_remaining: 0,
  answer: null,
  tier: null,
  tier_label: null,
  points: null,
  provisional: null,
  suggestion_answer_id: null,
  suggestion: null,
  ...fields,
});

export async function submitAnswer(
  ctx: Ctx,
  playerId: string,
  playId: string,
  position: number,
  text: string,
  confirmAnswerId: number | null,
): Promise<AnswerOut> {
  const { db, cfg } = ctx;
  const pa = await openPlayAnswer(db, playerId, playId, position);
  const now = ctx.clock.now();
  if (isExpired(pa.served_at, now, cfg)) {
    const res = await q(
      db,
      `UPDATE play_answers SET outcome = 'timed_out', points = 0, raw_text = ?, submitted_at = ?
        WHERE id = ? AND outcome = 'pending'`,
      text,
      iso(now),
      pa.id,
    ).run();
    if (res.meta.changes === 0) throw await lostRace(db, pa.id);
    return answerOut({ status: "timed_out" });
  }

  const remaining = secondsRemaining(pa.served_at, now, cfg);
  const match = await matchAnswer(db, pa.prompt_id, text, cfg.fuzzyThreshold);

  if (confirmAnswerId !== null) {
    // A confirm is only honoured if the typed text really maps to that answer.
    const accept = (match.kind === "exact" || match.kind === "suggestion") && match.answerId === confirmAnswerId;
    if (!accept) return answerOut({ status: "rejected", seconds_remaining: remaining });
  } else if (match.kind === "suggestion") {
    return answerOut({
      status: "suggestion",
      seconds_remaining: remaining,
      suggestion_answer_id: match.answerId!,
      suggestion: match.displayText!,
    });
  } else if (match.kind === "rejected") {
    return answerOut({ status: "rejected", seconds_remaining: remaining });
  }

  // Accept. Score against the distribution including this answer; the counters move in
  // the same statement as the accept (trigger trg_play_answers_count_accepted).
  const answerId = match.answerId!;
  const [distRes, totalRes] = await db.batch([
    q(
      db,
      `SELECT a.id, a.prior_count + coalesce(s.count, 0) AS effective
         FROM answers a LEFT JOIN answer_stats s ON s.answer_id = a.id AND s.prompt_id = a.prompt_id
        WHERE a.prompt_id = ?`,
      pa.prompt_id,
    ),
    q(
      db,
      `SELECT p.min_sample, coalesce(ps.total, 0) AS total
         FROM prompts p LEFT JOIN prompt_stats ps ON ps.prompt_id = p.id WHERE p.id = ?`,
      pa.prompt_id,
    ),
  ]);
  const distribution = new Map(rows<{ id: number; effective: number }>([distRes], 0).map((r) => [r.id, r.effective]));
  distribution.set(answerId, (distribution.get(answerId) ?? 0) + 1);
  const { min_sample, total } = rows<{ min_sample: number; total: number }>([totalRes], 0)[0];
  const score = scoreAnswer(distribution, answerId, total + 1, min_sample);

  const res = await q(
    db,
    `UPDATE play_answers
        SET outcome = 'answered', answer_id = ?, raw_text = ?, submitted_at = ?,
            tier = ?, points = ?, provisional = ?
      WHERE id = ? AND outcome = 'pending'`,
    answerId,
    text,
    iso(now),
    score.tier.key,
    score.points,
    score.provisional,
    pa.id,
  ).run();
  if (res.meta.changes === 0) throw await lostRace(db, pa.id);
  return answerOut({
    status: "accepted",
    seconds_remaining: remaining,
    answer: match.displayText!,
    tier: score.tier.key,
    tier_label: score.tier.label,
    points: score.points,
    provisional: score.provisional,
  });
}

export async function passPrompt(ctx: Ctx, playerId: string, playId: string, position: number): Promise<Outcome> {
  const { db, cfg } = ctx;
  const pa = await openPlayAnswer(db, playerId, playId, position);
  const now = ctx.clock.now();
  // The grace window only lets a late *answer* in. A pass sent once the clock reads zero (the
  // client passes for you when time runs out) is a timeout, not a choice to yield the floor.
  const outcome: Outcome = now.getTime() >= deadline(pa.served_at, cfg).getTime() ? "timed_out" : "passed";
  const res = await q(
    db,
    "UPDATE play_answers SET outcome = ?, points = 0, submitted_at = ? WHERE id = ? AND outcome = 'pending'",
    outcome,
    iso(now),
    pa.id,
  ).run();
  if (res.meta.changes === 0) throw await lostRace(db, pa.id);
  return outcome;
}

export async function finishPlay(ctx: Ctx, playerId: string, playId: string): Promise<void> {
  const { db, cfg } = ctx;
  const play = await loadPlay(db, playerId, playId);
  if (play.finished_at !== null) return;
  const [rpRes, paRes, roundRes, statsRes] = await db.batch([
    roundPromptsStmt(db, play.round_id),
    playAnswersStmt(db, play.id),
    q(db, "SELECT * FROM rounds WHERE id = ?", play.round_id),
    q(db, "SELECT * FROM player_stats WHERE player_id = ?", playerId),
  ]);
  const answers = byPosition(rows<PlayAnswerRow>([paRes], 0));
  const now = ctx.clock.now();
  const finishedAt = iso(now);
  const writes: D1PreparedStatement[] = [];
  for (const rp of rows<RoundPromptRow>([rpRes], 0)) {
    const pa = answers.get(rp.position);
    if (!pa) throw new GameError(409, "unfinished", `Prompt ${rp.position} has not been played`);
    const expire = expireIfDue(db, pa, now, cfg);
    if (expire) writes.push(expire);
    if (pa.outcome === "pending") throw new GameError(409, "prompt_open", `Prompt ${rp.position} is still open`);
  }

  const total = [...answers.values()].reduce((sum, pa) => sum + (pa.points ?? 0), 0);
  writes.push(
    q(
      db,
      "UPDATE plays SET total_points = ?, finished_at = ? WHERE id = ? AND finished_at IS NULL",
      total,
      finishedAt,
      play.id,
    ),
  );
  const round = rows<RoundRow>([roundRes], 0)[0];
  const stats = rows<PlayerStatsRow>([statsRes], 0)[0];
  if (bool(play.counts_for_streak) && stats && round.round_date) {
    const next = applyDailyFinish(stats, round.round_date);
    if (next) {
      // Only if this request is the one that finished the play, and nothing moved the streak meanwhile.
      writes.push(
        q(
          db,
          `UPDATE player_stats SET current_streak = ?, best_streak = ?, last_daily_date = ?
            WHERE player_id = ? AND last_daily_date IS ?
              AND EXISTS (SELECT 1 FROM plays WHERE id = ? AND finished_at = ?)`,
          next.current_streak,
          next.best_streak,
          next.last_daily_date,
          playerId,
          stats.last_daily_date,
          play.id,
          finishedAt,
        ),
      );
    }
  }
  writes.push(refreshPlayerTotals(db, [playerId]));
  await db.batch(writes);
}

// --------------------------------------------------------------------------- results

export interface TopAnswer {
  answer: string;
  count: number;
  share: number;
}

export interface PromptResult {
  position: number;
  text: string;
  rules_note: string | null;
  outcome: Outcome;
  your_answer: string | null;
  tier: string | null;
  tier_label: string | null;
  points: number;
  provisional: boolean;
  your_count: number;
  your_share: number;
  total_answers: number;
  top_answers: TopAnswer[];
  gem: string | null;
}

/** How this play's total compares with everyone who finished the same round. */
export interface HouseStanding {
  /** Finished plays of the round, this one included. */
  players: number;
  /** Share of the other players whose total is strictly lower (0 when alone). */
  better_than: number;
  /** Count of finished totals in HOUSE_BUCKETS equal bins over 0…prompt_count × 100. */
  buckets: number[];
}

export const HOUSE_BUCKETS = 14;

export function houseStanding(totals: { t: number; n: number }[], yours: number, promptCount: number): HouseStanding {
  const max = Math.max(1, promptCount * 100);
  const buckets = new Array<number>(HOUSE_BUCKETS).fill(0);
  let players = 0;
  let lower = 0;
  for (const { t, n } of totals) {
    players += n;
    if (t < yours) lower += n;
    const b = Math.min(HOUSE_BUCKETS - 1, Math.max(0, Math.floor((t / max) * HOUSE_BUCKETS)));
    buckets[b] += n;
  }
  const others = players - 1;
  return { players, better_than: others > 0 ? pyRound(lower / others, 4) : 0, buckets };
}

export interface PlayResults {
  play_id: string;
  round: RoundOut;
  total_points: number;
  rescored: boolean;
  prompts: PromptResult[];
  share_text: string;
  streak: number | null;
  house: HouseStanding;
}

function roundTitle(round: RoundRow, countsForStreak: boolean, packTitle: string | null): string {
  if (round.kind === "daily") return `Debatillion #${round.number}${countsForStreak ? "" : " (archive)"}`;
  if (round.kind === "pack") return `Debatillion · ${packTitle || "Pack"}`;
  return "Debatillion Unlimited";
}

const share = (count: number, total: number) => (total ? pyRound(count / total, 4) : 0);

export async function playResults(ctx: Ctx, playerId: string, playId: string, today: string): Promise<PlayResults> {
  const { db } = ctx;
  const play = await one<PlayRow>(db, "SELECT * FROM plays WHERE id = ? AND player_id = ?", playId, playerId);
  if (!play) throw notFound("Play");
  if (play.finished_at === null) throw new GameError(409, "not_finished", "Finish the play to see results");

  const results = await db.batch([
    q(db, "SELECT r.*, pk.title AS pack_title FROM rounds r LEFT JOIN packs pk ON pk.id = r.pack_id WHERE r.id = ?", play.round_id),
    q(
      db,
      `SELECT rp.position, rp.prompt_id, p.text, p.rules_note, g.display_text AS gem, coalesce(ps.total, 0) AS total
         FROM round_prompts rp
         JOIN prompts p ON p.id = rp.prompt_id
         LEFT JOIN answers g ON g.id = rp.gem_answer_id
         LEFT JOIN prompt_stats ps ON ps.prompt_id = rp.prompt_id
        WHERE rp.round_id = ?
        ORDER BY rp.position`,
      play.round_id,
    ),
    q(
      db,
      `SELECT pa.*, a.display_text AS answer_text, coalesce(s.count, 0) AS answer_count
         FROM play_answers pa
         LEFT JOIN answers a ON a.id = pa.answer_id
         LEFT JOIN answer_stats s ON s.prompt_id = pa.prompt_id AND s.answer_id = pa.answer_id
        WHERE pa.play_id = ?`,
      play.id,
    ),
    q(
      db,
      `SELECT prompt_id, display_text, count FROM (
           SELECT s.prompt_id, a.display_text, s.count,
                  row_number() OVER (PARTITION BY s.prompt_id
                                     ORDER BY s.count DESC, a.display_text COLLATE NOCASE, a.display_text) AS rn
             FROM answer_stats s JOIN answers a ON a.id = s.answer_id
            WHERE s.count > 0 AND s.prompt_id IN (SELECT prompt_id FROM round_prompts WHERE round_id = ?)
       ) WHERE rn <= ? ORDER BY prompt_id, rn`,
      play.round_id,
      TOP_N,
    ),
    q(db, "SELECT * FROM player_stats WHERE player_id = ?", playerId),
    roundOutStmt(db, play.round_id, playerId),
    q(
      db,
      `SELECT coalesce(final_total_points, total_points) AS t, count(*) AS n
         FROM plays WHERE round_id = ? AND finished_at IS NOT NULL GROUP BY t`,
      play.round_id,
    ),
  ]);
  const round = rows<RoundRow & { pack_title: string | null }>(results, 0)[0];
  const answers = byPosition(rows<PlayAnswerRow & { answer_text: string | null; answer_count: number }>(results, 2) as PlayAnswerRow[]);
  const top = new Map<number, TopAnswer[]>();

  const prompts: PromptResult[] = [];
  const tierKeys: (string | null)[] = [];
  for (const rp of rows<{ position: number; prompt_id: number; text: string; rules_note: string | null; gem: string | null; total: number }>(results, 1)) {
    const pa = answers.get(rp.position) as PlayAnswerRow & { answer_text: string | null; answer_count: number };
    if (!top.has(rp.prompt_id)) {
      top.set(
        rp.prompt_id,
        rows<{ prompt_id: number; display_text: string; count: number }>(results, 3)
          .filter((r) => r.prompt_id === rp.prompt_id)
          .map((r) => ({ answer: r.display_text, count: r.count, share: share(r.count, rp.total) })),
      );
    }
    const rescored = pa.final_points !== null;
    const tierKey = rescored ? pa.final_tier : pa.tier;
    const yourCount = pa.answer_id !== null ? pa.answer_count : 0;
    tierKeys.push(pa.outcome === "answered" ? tierKey : null);
    prompts.push({
      position: rp.position,
      text: rp.text,
      rules_note: rp.rules_note,
      outcome: pa.outcome,
      your_answer: pa.answer_id !== null ? pa.answer_text : null,
      tier: tierKey,
      tier_label: tierKey ? TIERS_BY_KEY[tierKey].label : null,
      points: rescored ? pa.final_points! : (pa.points ?? 0),
      provisional: bool(pa.provisional),
      your_count: yourCount,
      your_share: share(yourCount, rp.total),
      total_answers: rp.total,
      top_answers: top.get(rp.prompt_id)!,
      gem: rp.gem,
    });
  }

  const totalPoints = play.final_total_points ?? play.total_points;
  const countsForStreak = bool(play.counts_for_streak);
  let streak: number | null = null;
  if (countsForStreak) {
    const stats = rows<PlayerStatsRow>(results, 4)[0];
    streak = stats ? displayedStreak(stats, today) : 0;
  }
  return {
    play_id: play.id,
    round: toRoundOut(rows<Parameters<typeof toRoundOut>[0]>(results, 5)[0]),
    total_points: totalPoints,
    rescored: play.final_total_points !== null,
    prompts,
    share_text: shareText(roundTitle(round, countsForStreak, round.pack_title), tierKeys, totalPoints, streak),
    streak,
    house: houseStanding(rows<{ t: number; n: number }>(results, 6), totalPoints, prompts.length),
  };
}
