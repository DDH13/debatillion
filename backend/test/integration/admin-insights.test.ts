// The admin console's player data: responses, passes, per-answer counts and the points real
// popularity would give.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ADMIN, loadContent, newPlayer, START, useClient, type Client } from "../helpers";

async function singlePromptDaily() {
  await loadContent({
    prompts: [
      {
        text: "Name a logical fallacy",
        min_sample: 5,
        answers: [
          { text: "Straw man", points: 85 },
          { text: "Ad hominem", points: 85 },
          { text: "Red herring", points: 10 },
        ],
      },
    ],
  });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rounds (kind, number, round_date) VALUES ('daily', 1, ?)").bind(START.slice(0, 10)),
    env.DB.prepare(
      "INSERT INTO round_prompts (round_id, position, prompt_id) VALUES ((SELECT max(id) FROM rounds), 1, (SELECT id FROM prompts))",
    ),
  ]);
  return (await env.DB.prepare("SELECT id FROM prompts").first<number>("id"))!;
}

/** One player: each text in `guesses` is submitted in turn, then the prompt is passed if still open. */
async function play(client: Client, guesses: string[], pass = false) {
  const me = await newPlayer(client);
  const today = (await client.get("/rounds/today", { headers: me })).body;
  const playId = (await client.post(`/rounds/${today.id}/plays`, { headers: me })).body.play_id;
  await client.post(`/plays/${playId}/prompts/1/serve`, { headers: me });
  for (const text of guesses) await client.post(`/plays/${playId}/prompts/1/answer`, { json: { text }, headers: me });
  if (pass) await client.post(`/plays/${playId}/prompts/1/pass`, { headers: me });
  await client.post(`/plays/${playId}/finish`, { headers: me });
}

describe("admin insights", () => {
  const c = useClient();

  it("shows what players answered and passed", async () => {
    const client = c.current;
    const pid = await singlePromptDaily();
    for (let i = 0; i < 4; i++) await play(client, ["Straw man"]);
    await play(client, ["Ad hominem"]);
    await play(client, ["Gish gallop", "Straw man"]); // a rejected guess, then an answer
    await play(client, ["gish-gallop"], true);
    await play(client, ["Motte and bailey"], true);

    const [summary] = (await client.get("/admin/prompts", { headers: ADMIN })).body;
    expect([summary.responses, summary.passes, summary.timeouts]).toEqual([6, 2, 0]);

    const detail = (await client.get(`/admin/prompts/${pid}`, { headers: ADMIN })).body;
    expect([detail.responses, detail.passes]).toEqual([6, 2]);
    const answers = Object.fromEntries(detail.answers.map((a: any) => [a.display_text, [a.count, a.points, a.suggested_points]]));
    // 5 of 6 said Straw man: the most popular answer is Stock Argument; Ad hominem is rare.
    expect(answers).toEqual({ "Straw man": [5, 85, 10], "Ad hominem": [1, 85, 60], "Red herring": [0, 10, null] });
  });

  it("suggests nothing before the prompt has min_sample answers", async () => {
    const client = c.current;
    const pid = await singlePromptDaily();
    await play(client, ["Straw man"]);
    const detail = (await client.get(`/admin/prompts/${pid}`, { headers: ADMIN })).body;
    expect(detail.answers.map((a: any) => a.suggested_points)).toEqual([null, null, null]);
  });
});
