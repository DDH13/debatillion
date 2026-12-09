import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ADMIN, loadContent, newPlayer, START, useClient, type Client } from "../helpers";

/** Today's daily with a single prompt, so each simulated player is a handful of requests. */
async function singlePromptDaily(answers: string[]) {
  await loadContent({ prompts: [{ text: "Simulation prompt", min_sample: 30, answers }] });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rounds (kind, number, round_date) VALUES ('daily', 1, ?)").bind(START.slice(0, 10)),
    env.DB.prepare(
      "INSERT INTO round_prompts (round_id, position, prompt_id) VALUES ((SELECT max(id) FROM rounds), 1, (SELECT id FROM prompts))",
    ),
  ]);
}

async function playOne(client: Client, text: string) {
  const me = await newPlayer(client);
  const today = (await client.get("/rounds/today", { headers: me })).body;
  const playId = (await client.post(`/rounds/${today.id}/plays`, { headers: me })).body.play_id;
  await client.post(`/plays/${playId}/prompts/1/serve`, { headers: me });
  const answer = (await client.post(`/plays/${playId}/prompts/1/answer`, { json: { text }, headers: me })).body;
  await client.post(`/plays/${playId}/finish`, { headers: me });
  return { me, answer: { play_id: playId, ...answer } };
}

/** Deterministic shuffle (mulberry32), standing in for Python's random.Random(42). */
function shuffle<T>(items: T[], seed: number): T[] {
  let a = seed;
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

describe("at scale", () => {
  const c = useClient();

  it("keeps counters consistent under concurrent answers", async () => {
    const client = c.current;
    await singlePromptDaily(["Straw man", "Ad hominem", "Red herring"]);
    const players: [Record<string, string>, string][] = [];
    for (let i = 0; i < 40; i++) {
      const me = await newPlayer(client);
      const today = (await client.get("/rounds/today", { headers: me })).body;
      const playId = (await client.post(`/rounds/${today.id}/plays`, { headers: me })).body.play_id;
      await client.post(`/plays/${playId}/prompts/1/serve`, { headers: me });
      players.push([me, playId]);
    }
    const texts = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? "Straw man" : "Ad hominem"));
    const answer = async (i: number) => {
      const [me, playId] = players[i];
      const r = await client.post(`/plays/${playId}/prompts/1/answer`, { json: { text: texts[i] }, headers: me });
      return r.body.status ?? r.body.error;
    };

    // Each player also double-submits concurrently; exactly one of the pair may be accepted.
    const statuses = await Promise.all([...players.keys(), ...players.keys()].map(answer));
    expect(statuses.filter((s) => s === "accepted")).toHaveLength(40);
    expect(statuses.filter((s) => s === "already_resolved")).toHaveLength(40);

    const counts = Object.fromEntries(
      (
        await env.DB.prepare(
          "SELECT a.display_text, s.count FROM answer_stats s JOIN answers a ON a.id = s.answer_id",
        ).all<{ display_text: string; count: number }>()
      ).results.map((r) => [r.display_text, r.count]),
    );
    const total = await env.DB.prepare("SELECT total FROM prompt_stats").first<number>("total");
    const answered = await env.DB.prepare("SELECT count(*) AS n FROM play_answers WHERE outcome = 'answered'").first<number>("n");
    expect(counts).toEqual({ "Straw man": 20, "Ad hominem": 20 });
    expect([total, answered]).toEqual([40, 40]);
  });

  it("simulates 200 players, then rescores", async () => {
    const client = c.current;
    const mix: Record<string, number> = { Alpha: 100, Bravo: 50, Charlie: 30, Delta: 15, Echo: 4, Foxtrot: 1 };
    await singlePromptDaily(Object.keys(mix));
    const texts = shuffle(
      Object.entries(mix).flatMap(([t, n]) => Array(n).fill(t) as string[]),
      42,
    );
    // Python's order put a non-Foxtrot answer first; keep the "first player is provisional" check meaningful.
    expect(texts[0]).not.toBe("Foxtrot");

    const played = [];
    for (const text of texts) played.push({ text, ...(await playOne(client, text)) });
    expect(played.every((p) => p.answer.status === "accepted")).toBe(true);
    // The first players scored against a near-empty pool, so their scores were provisional.
    expect(played[0].answer.provisional).toBe(true);
    expect(played.at(-1)!.answer.provisional).toBe(false);

    const roundId = await env.DB.prepare("SELECT id FROM rounds").first<number>("id");
    const r = await client.post(`/admin/rounds/${roundId}/rescore`, { headers: ADMIN });
    expect(r.body).toEqual({ round_id: roundId, plays_rescored: 200 });

    const expected: Record<string, [string, number]> = {
      Alpha: ["stock_argument", 10], // percentile 0
      Bravo: ["fine_point", 30], // 0.5
      Charlie: ["rare_rebuttal", 60], // 0.75
      Delta: ["esoteric_theory", 85], // 0.9
      Echo: ["esoteric_theory", 85], // 0.975
      Foxtrot: ["silver_bullet", 100], // 0.995
    };
    const rows = (
      await env.DB.prepare(
        `SELECT a.display_text, pa.final_tier, pa.final_points, pa.provisional
           FROM play_answers pa JOIN answers a ON a.id = pa.answer_id`,
      ).all<{ display_text: string; final_tier: string; final_points: number; provisional: number }>()
    ).results;
    const tally: Record<string, number> = {};
    for (const row of rows) {
      tally[row.display_text] = (tally[row.display_text] ?? 0) + 1;
      expect([row.final_tier, row.final_points], row.display_text).toEqual(expected[row.display_text]);
      expect(row.provisional).toBe(0);
    }
    expect(tally).toEqual(mix);

    // Results and the logbook use the final points.
    const first = played[0];
    const results = (await client.get(`/plays/${first.answer.play_id}/results`, { headers: first.me })).body;
    const [tier, points] = expected[first.text];
    expect(results.rescored).toBe(true);
    expect([results.prompts[0].tier, results.total_points]).toEqual([tier, points]);
    expect(results.prompts[0].total_answers).toBe(200);
    expect(results.prompts[0].top_answers.map((a: any) => a.answer)).toEqual(Object.keys(mix).slice(0, 5));
    const log = (await client.get("/me/logbook", { headers: first.me })).body;
    expect([log.best_points, log.rounds_played]).toEqual([points, 1]);
  });
});
