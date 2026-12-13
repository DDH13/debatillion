// Answers imported with `points` always score exactly those points, whatever players pick.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { importContent } from "../../src/services/importer";
import { ADMIN, loadContent, newPlayer, START, useClient, type Client } from "../helpers";

const ANSWERS = [
  { text: "Straw man", points: 85 },
  { text: "Ad hominem", points: 100 },
  { text: "Red herring", points: 10 },
  "Slippery slope", // no points: scored by rarity
];

async function singlePromptDaily() {
  await loadContent({ prompts: [{ text: "Fixed prompt", min_sample: 30, answers: ANSWERS }] });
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
  return { me, playId, answer, roundId: today.id as number };
}

const scored = (a: { tier: string; points: number; provisional: boolean }) => [a.tier, a.points, a.provisional];

describe("fixed points", () => {
  const c = useClient();

  it("scores the sheet's points however popular the answer gets", async () => {
    const client = c.current;
    await singlePromptDaily();

    // The first player's Silver Bullet isn't capped, even far below min_sample.
    expect(scored((await playOne(client, "Ad hominem")).answer)).toEqual(["silver_bullet", 100, false]);
    // An answer without points is still scored by rarity (and provisional below min_sample).
    expect((await playOne(client, "Slippery slope")).answer.provisional).toBe(true);

    let last;
    for (let i = 0; i < 12; i++) last = await playOne(client, "Straw man");
    expect(scored(last!.answer)).toEqual(["esoteric_theory", 85, false]);
    expect(scored((await playOne(client, "Red herring")).answer)).toEqual(["stock_argument", 10, false]);

    // A manual rescore keeps them.
    const r = await client.post(`/admin/rounds/${last!.roundId}/rescore`, { headers: ADMIN });
    expect(r.body.plays_rescored).toBe(15);
    const results = (await client.get(`/plays/${last!.playId}/results`, { headers: last!.me })).body;
    expect([results.prompts[0].tier, results.prompts[0].points]).toEqual(["esoteric_theory", 85]);
  });

  it("imports points, rejects values that aren't a tier, and clears them on re-import", async () => {
    const points = async () =>
      Object.fromEntries(
        (await env.DB.prepare("SELECT display_text, points FROM answers").all<{ display_text: string; points: number | null }>())
          .results.map((a) => [a.display_text, a.points]),
      );
    await importContent(env.DB, { prompts: [{ text: "P", answers: ANSWERS }] });
    expect(await points()).toEqual({ "Straw man": 85, "Ad hominem": 100, "Red herring": 10, "Slippery slope": null });

    await expect(importContent(env.DB, { prompts: [{ text: "P", answers: [{ text: "Straw man", points: 15 }] }] })).rejects.toThrow(
      "Straw man: points must be one of 10, 30, 60, 85, 100, got 15",
    );

    await importContent(env.DB, { prompts: [{ text: "P", answers: [{ text: "Straw man", prior: 4 }] }] });
    expect((await points())["Straw man"]).toBeNull();
  });
});
