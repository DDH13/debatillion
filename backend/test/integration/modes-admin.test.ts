import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ADMIN, newPlayer, useClient } from "../helpers";
// The seed file ships with the backend; vite inlines it as a string.
import seed from "../../seed/prompts.yaml?raw";

const promptIdsOf = async (roundId: number) =>
  new Set(
    (await env.DB.prepare("SELECT prompt_id FROM round_prompts WHERE round_id = ?").bind(roundId).all<{ prompt_id: number }>())
      .results.map((r) => r.prompt_id),
  );

describe("pack and unlimited modes", () => {
  const c = useClient({ content: true });

  it("unlimited rounds skip prompts reserved for dailies", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    // Schedule today + 2 future days: 21 of the 22 approved prompts are reserved.
    await client.post("/admin/rounds/schedule", { params: { days: "3" }, headers: ADMIN });
    const r = await client.post("/unlimited/plays", { headers: me });
    expect(r.status).toBe(201);
    expect(r.body.counts_for_streak).toBe(false);
    expect([r.body.round.kind, r.body.round.prompt_count]).toEqual(["unlimited", 1]);

    const daily = new Set(
      (
        await env.DB.prepare(
          "SELECT rp.prompt_id FROM round_prompts rp JOIN rounds r ON r.id = rp.round_id WHERE r.kind = 'daily'",
        ).all<{ prompt_id: number }>()
      ).results.map((x) => x.prompt_id),
    );
    const mine = await promptIdsOf(r.body.round.id);
    expect(mine.size).toBeGreaterThan(0);
    expect([...mine].filter((id) => daily.has(id))).toEqual([]);
  });

  it("unlimited prefers unseen prompts and can't be hijacked", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const other = await newPlayer(client);
    const first = (await client.post("/unlimited/plays", { headers: me })).body;
    const second = (await client.post("/unlimited/plays", { headers: me })).body;
    expect([first.round.prompt_count, second.round.prompt_count]).toEqual([7, 7]);
    const a = await promptIdsOf(first.round.id);
    const b = await promptIdsOf(second.round.id);
    expect([...a].filter((id) => b.has(id))).toEqual([]); // the second round avoids prompts already seen

    // Someone else's personal round can't be started via the daily endpoint.
    expect((await client.post(`/rounds/${first.round.id}/plays`, { headers: other })).status).toBe(404);
  });

  it("plays a pack and lists packs", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const packs = (await client.get("/packs")).body;
    expect(packs).toEqual([{ slug: "duo", title: "Duo Pack", description: null, prompt_count: 2 }]);
    const r = await client.post("/packs/duo/plays", { headers: me });
    expect(r.status).toBe(201);
    expect([r.body.round.kind, r.body.round.prompt_count, r.body.round.pack_slug]).toEqual(["pack", 2, "duo"]);
    const play = `/plays/${r.body.play_id}`;
    for (const pos of [1, 2]) {
      const served = (await client.post(`${play}/prompts/${pos}/serve`, { headers: me })).body;
      expect(["Test prompt 1", "Test prompt 2"]).toContain(served.text);
      await client.post(`${play}/prompts/${pos}/answer`, { json: { text: "Ad hominem" }, headers: me });
    }
    const results = (await client.post(`${play}/finish`, { headers: me })).body;
    expect(results.share_text.startsWith("Debatillion · Duo Pack ")).toBe(true);
    expect((await client.post("/packs/nope/plays", { headers: me })).status).toBe(404);
  });

  it("admin requires the key", async () => {
    const client = c.current;
    expect((await client.post("/admin/rounds/schedule")).status).toBe(403);
    expect((await client.post("/admin/rounds/schedule", { headers: { "X-Admin-Key": "wrong" } })).status).toBe(403);
  });
});

describe("content import", () => {
  const c = useClient();

  it("validates imports", async () => {
    const client = c.current;
    const badYaml = await client.post("/admin/prompts/import", { body: "prompts: [", headers: ADMIN });
    expect(badYaml.status).toBe(422);
    const clash = `
prompts:
  - text: Clash
    answers:
      - {text: Alpha, aliases: [Same]}
      - {text: Beta, aliases: [same]}
`;
    let r = await client.post("/admin/prompts/import", { body: clash, headers: ADMIN });
    expect(r.status).toBe(422);
    expect(r.body.detail).toContain("belongs to both");
    expect(r.body.detail).toBe("'Clash': alias 'same' belongs to both 'Alpha' and 'Beta'");

    const good = '{"prompts": [{"text": "JSON works too", "answers": ["One", {"text": "Two", "prior": 3}]}]}';
    r = await client.post("/admin/prompts/import", { body: good, headers: ADMIN });
    expect(r.status).toBe(200);
    expect([r.body.prompts_created, r.body.answers_created]).toEqual([1, 2]);

    // Re-importing is idempotent: nothing new is created.
    r = await client.post("/admin/prompts/import", { body: good, headers: ADMIN });
    expect([r.body.prompts_created, r.body.prompts_updated, r.body.answers_created, r.body.aliases_created]).toEqual([
      0, 1, 0, 0,
    ]);
  });

  it("imports the seed file", async () => {
    const client = c.current;
    const r = await client.post("/admin/prompts/import", { body: seed, headers: ADMIN });
    expect(r.status).toBe(200);
    expect(r.body.prompts_created).toBeGreaterThanOrEqual(30);
    expect(r.body.warnings).toEqual([]);
  });
});
