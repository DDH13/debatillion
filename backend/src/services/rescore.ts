/** Recompute final points for a round once its distribution has settled. */
import { all, jsonList, q, type Outcome } from "../db";
import { refreshPlayerTotals } from "./players";
import { fixedScore, scoreAnswer } from "./scoring";

/**
 * Set final_points/final_tier on every prompt of the round's finished plays, and
 * final_total_points on the plays. Returns the number of plays rescored.
 *
 * All updates go out as three set-based statements in one batch, so even a busy
 * day's round costs a handful of D1 queries.
 */
export async function rescoreRound(db: D1Database, roundId: number): Promise<number> {
  const plays = await all<{ id: string; player_id: string }>(
    db,
    "SELECT id, player_id FROM plays WHERE round_id = ? AND finished_at IS NOT NULL",
    roundId,
  );
  if (plays.length === 0) return 0;

  const [answersRes, distRes, promptRes] = await db.batch([
    q(
      db,
      `SELECT pa.id, pa.play_id, pa.prompt_id, pa.outcome, pa.answer_id
         FROM play_answers pa JOIN plays pl ON pl.id = pa.play_id
        WHERE pl.round_id = ? AND pl.finished_at IS NOT NULL`,
      roundId,
    ),
    q(
      db,
      `SELECT a.prompt_id, a.id, a.points, a.prior_count + coalesce(s.count, 0) AS effective
         FROM answers a LEFT JOIN answer_stats s ON s.answer_id = a.id AND s.prompt_id = a.prompt_id
        WHERE a.prompt_id IN (SELECT prompt_id FROM round_prompts WHERE round_id = ?)`,
      roundId,
    ),
    q(
      db,
      `SELECT p.id, p.min_sample, coalesce(ps.total, 0) AS total
         FROM prompts p LEFT JOIN prompt_stats ps ON ps.prompt_id = p.id
        WHERE p.id IN (SELECT prompt_id FROM round_prompts WHERE round_id = ?)`,
      roundId,
    ),
  ]);

  const distributions = new Map<number, Map<number, number>>();
  const fixedPoints = new Map<number, number>();
  for (const r of distRes.results as { prompt_id: number; id: number; points: number | null; effective: number }[]) {
    if (!distributions.has(r.prompt_id)) distributions.set(r.prompt_id, new Map());
    distributions.get(r.prompt_id)!.set(r.id, r.effective);
    if (r.points !== null) fixedPoints.set(r.id, r.points);
  }
  const prompts = new Map(
    (promptRes.results as { id: number; min_sample: number; total: number }[]).map((p) => [p.id, p]),
  );

  const answerUpdates: { id: number; fp: number; ft: string | null; pv?: boolean }[] = [];
  const totals = new Map(plays.map((p) => [p.id, 0]));
  for (const pa of answersRes.results as {
    id: number;
    play_id: string;
    prompt_id: number;
    outcome: Outcome;
    answer_id: number | null;
  }[]) {
    if (pa.outcome !== "answered" || pa.answer_id === null) {
      answerUpdates.push({ id: pa.id, fp: 0, ft: null });
      continue;
    }
    const prompt = prompts.get(pa.prompt_id)!;
    const fixed = fixedPoints.get(pa.answer_id);
    const score =
      fixed !== undefined
        ? fixedScore(fixed)
        : scoreAnswer(distributions.get(pa.prompt_id) ?? new Map(), pa.answer_id, prompt.total, prompt.min_sample);
    answerUpdates.push({ id: pa.id, fp: score.points, ft: score.tier.key, pv: score.provisional });
    totals.set(pa.play_id, (totals.get(pa.play_id) ?? 0) + score.points);
  }

  await db.batch([
    q(
      db,
      `UPDATE play_answers
          SET final_points = j.value ->> 'fp',
              final_tier = j.value ->> 'ft',
              provisional = coalesce(j.value ->> 'pv', play_answers.provisional)
         FROM json_each(?) j
        WHERE play_answers.id = j.value ->> 'id'`,
      jsonList(answerUpdates),
    ),
    q(
      db,
      `UPDATE plays SET final_total_points = j.value ->> 't'
         FROM json_each(?) j
        WHERE plays.id = j.value ->> 'id'`,
      jsonList([...totals].map(([id, t]) => ({ id, t }))),
    ),
    refreshPlayerTotals(
      db,
      plays.map((p) => p.player_id),
    ),
  ]);
  return plays.length;
}
