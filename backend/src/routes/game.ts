/** Player-facing routes: players, rounds, archive, packs, plays, logbook. */
import { Hono } from "hono";
import { one } from "../db";
import { AnswerIn, PlayerCreate } from "../schemas";
import { gameDay } from "../services/clock";
import { notFound, pyRound } from "../services/errors";
import * as gameplay from "../services/gameplay";
import { createPlayer } from "../services/players";
import { createAdhocRoundAndPlay, ensureDailyRound, roundOut, roundsOut } from "../services/rounds";
import { displayedStreak } from "../services/streaks";
import type { PlayerStatsRow } from "../db";
import { intParam, intQuery, jsonBody, requirePlayer, uuidParam, type AppEnv, type C } from "./util";

const ARCHIVE_PAGE_SIZE = 20;

export const game = new Hono<AppEnv>();

game.post("/players", async (c) => {
  const body = await jsonBody(c, PlayerCreate, true);
  const { playerId, token } = await createPlayer(c.get("ctx").db, c.get("ctx").clock, body?.display_name ?? null);
  return c.json({ player_id: playerId, token }, 201);
});

// --------------------------------------------------------------------------- rounds

game.get("/rounds/today", requirePlayer, async (c) => {
  const { db, clock } = c.get("ctx");
  const round = await ensureDailyRound(db, gameDay(clock));
  return c.json(await roundOut(db, round.id, c.get("playerId")));
});

game.get("/rounds/:number", requirePlayer, async (c) => {
  const { db, clock } = c.get("ctx");
  const number = intParam(c, "number");
  const [out] = await roundsOut(
    db,
    c.get("playerId"),
    "WHERE r.kind = 'daily' AND r.number = ?2 AND r.round_date <= ?3",
    number,
    gameDay(clock),
  );
  if (!out) throw notFound("Round");
  return c.json(out);
});

game.get("/archive", requirePlayer, async (c) => {
  const { db, clock } = c.get("ctx");
  const page = intQuery(c, "page", 1, 1);
  const today = gameDay(clock);
  const total = await one<{ n: number }>(
    db,
    "SELECT count(*) AS n FROM rounds WHERE kind = 'daily' AND round_date < ?",
    today,
  );
  const items = await roundsOut(
    db,
    c.get("playerId"),
    "WHERE r.kind = 'daily' AND r.round_date < ?2 ORDER BY r.round_date DESC LIMIT ?3 OFFSET ?4",
    today,
    ARCHIVE_PAGE_SIZE,
    (page - 1) * ARCHIVE_PAGE_SIZE,
  );
  return c.json({ page, page_size: ARCHIVE_PAGE_SIZE, total: total?.n ?? 0, items });
});

game.post("/rounds/:round_id/plays", requirePlayer, async (c) => {
  const ctx = c.get("ctx");
  const roundId = intParam(c, "round_id");
  const today = gameDay(ctx.clock);
  const round = await gameplay.getVisibleRound(ctx.db, roundId, today);
  const { playId, countsForStreak } = await gameplay.startPlay(ctx, c.get("playerId"), round, today);
  return c.json(
    { play_id: playId, round: await roundOut(ctx.db, round.id, c.get("playerId")), counts_for_streak: countsForStreak },
    201,
  );
});

// --------------------------------------------------------------------------- packs & unlimited

game.get("/packs", async (c) => {
  const { results } = await c
    .get("ctx")
    .db.prepare(
      `SELECT pk.slug, pk.title, pk.description, count(p.id) AS prompt_count
         FROM packs pk LEFT JOIN prompts p ON p.pack_id = pk.id AND p.status = 'approved'
        GROUP BY pk.id
        ORDER BY pk.title COLLATE NOCASE, pk.title`,
    )
    .all();
  return c.json(results);
});

async function startAdhoc(c: C, kind: "pack" | "unlimited", packId: number | null) {
  const { db, clock } = c.get("ctx");
  const playerId = c.get("playerId");
  const { roundId, playId } = await createAdhocRoundAndPlay(
    db,
    playerId,
    gameDay(clock),
    kind,
    packId,
    clock.now().toISOString(),
  );
  return c.json({ play_id: playId, round: await roundOut(db, roundId, playerId), counts_for_streak: false }, 201);
}

game.post("/packs/:slug/plays", requirePlayer, async (c) => {
  const pack = await one<{ id: number }>(c.get("ctx").db, "SELECT id FROM packs WHERE slug = ?", c.req.param("slug"));
  if (!pack) throw notFound("Pack");
  return startAdhoc(c, "pack", pack.id);
});

game.post("/unlimited/plays", requirePlayer, (c) => startAdhoc(c, "unlimited", null));

// --------------------------------------------------------------------------- plays

game.post("/plays/:play_id/prompts/:position/serve", requirePlayer, async (c) => {
  const out = await gameplay.servePrompt(c.get("ctx"), c.get("playerId"), uuidParam(c, "play_id"), intParam(c, "position"));
  return c.json(out);
});

game.post("/plays/:play_id/prompts/:position/answer", requirePlayer, async (c) => {
  const playId = uuidParam(c, "play_id");
  const position = intParam(c, "position");
  const body = (await jsonBody(c, AnswerIn))!;
  const out = await gameplay.submitAnswer(
    c.get("ctx"),
    c.get("playerId"),
    playId,
    position,
    body.text,
    body.confirm_answer_id ?? null,
  );
  return c.json(out);
});

game.post("/plays/:play_id/prompts/:position/pass", requirePlayer, async (c) => {
  const outcome = await gameplay.passPrompt(c.get("ctx"), c.get("playerId"), uuidParam(c, "play_id"), intParam(c, "position"));
  return c.json({ outcome });
});

game.post("/plays/:play_id/finish", requirePlayer, async (c) => {
  const ctx = c.get("ctx");
  const playId = uuidParam(c, "play_id");
  await gameplay.finishPlay(ctx, c.get("playerId"), playId);
  return c.json(await gameplay.playResults(ctx, c.get("playerId"), playId, gameDay(ctx.clock)));
});

game.get("/plays/:play_id/results", requirePlayer, async (c) => {
  const ctx = c.get("ctx");
  return c.json(await gameplay.playResults(ctx, c.get("playerId"), uuidParam(c, "play_id"), gameDay(ctx.clock)));
});

// --------------------------------------------------------------------------- logbook

game.get("/me/logbook", requirePlayer, async (c) => {
  const { db, clock } = c.get("ctx");
  const stats = await one<PlayerStatsRow>(db, "SELECT * FROM player_stats WHERE player_id = ?", c.get("playerId"));
  if (!stats) throw notFound("Player");
  const played = stats.rounds_played;
  return c.json({
    current_streak: displayedStreak(stats, gameDay(clock)),
    best_streak: stats.best_streak,
    rounds_played: played,
    average_points: played ? pyRound(stats.total_points / played, 1) : 0,
    best_points: stats.best_points,
    last_daily_date: stats.last_daily_date,
  });
});
