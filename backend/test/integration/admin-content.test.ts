import { describe, expect, it } from "vitest";
import { ADMIN, newPlayer, startToday, useClient, type Client } from "../helpers";

async function promptId(client: Client, text: string): Promise<number> {
  const rows = (await client.get("/admin/prompts", { params: { q: text }, headers: ADMIN })).body;
  return rows.find((r: any) => r.text === text).id;
}

const detailOf = async (client: Client, id: number) => (await client.get(`/admin/prompts/${id}`, { headers: ADMIN })).body;

describe("admin content console", () => {
  const c = useClient({ content: true });

  it("requires the key", async () => {
    const client = c.current;
    expect((await client.get("/admin/prompts")).status).toBe(403);
    expect((await client.get("/admin/prompts", { headers: { "X-Admin-Key": "nope" } })).status).toBe(403);
    expect((await client.patch("/admin/answers/1", { json: {}, headers: { "X-Admin-Key": "nope" } })).status).toBe(403);
  });

  it("lists and filters prompts", async () => {
    const client = c.current;
    const rows = (await client.get("/admin/prompts", { headers: ADMIN })).body;
    expect(rows).toHaveLength(23);
    expect(rows[0]).toEqual({
      id: rows[0].id,
      text: "Test prompt 1",
      status: "approved",
      answer_count: 5,
      played: false,
      responses: 0,
      passes: 0,
      timeouts: 0,
    });
    const drafts = (await client.get("/admin/prompts", { params: { status: "draft" }, headers: ADMIN })).body;
    expect(drafts.map((r: any) => r.text)).toEqual(["Draft prompt"]);
    expect((await client.get("/admin/prompts", { params: { q: "prompt 2" }, headers: ADMIN })).body).toHaveLength(4);
    expect((await client.get("/admin/prompts", { params: { status: "bogus" }, headers: ADMIN })).status).toBe(422);
  });

  it("creates, edits and deletes prompts", async () => {
    const client = c.current;
    const r = await client.post("/admin/prompts", {
      json: { text: "  Name a famous debater " },
      headers: ADMIN,
    });
    expect(r.status).toBe(201);
    const created = r.body;
    expect([created.text, created.status, created.answers, created.min_sample]).toEqual([
      "Name a famous debater",
      "draft",
      [],
      30,
    ]);

    const pid = created.id;
    const dup = await client.post("/admin/prompts", { json: { text: "Test prompt 1" }, headers: ADMIN });
    expect([dup.status, dup.body.error]).toEqual([409, "prompt_exists"]);

    const patched = await client.patch(`/admin/prompts/${pid}`, {
      json: { status: "approved", rules_note: "Living or dead" },
      headers: ADMIN,
    });
    expect(patched.status).toBe(200);
    expect([patched.body.status, patched.body.rules_note, patched.body.text]).toEqual([
      "approved",
      "Living or dead",
      "Name a famous debater",
    ]);

    expect((await client.delete(`/admin/prompts/${pid}`, { headers: ADMIN })).status).toBe(204);
    expect((await client.get(`/admin/prompts/${pid}`, { headers: ADMIN })).status).toBe(404);
  });

  it("creates and edits answers and their aliases", async () => {
    const client = c.current;
    const pid = await promptId(client, "Test prompt 1");
    const straw = (await detailOf(client, pid)).answers.find((a: any) => a.display_text === "Straw man");
    expect([straw.aliases, straw.prior_count, straw.trivia]).toEqual([["strawman"], 10, null]);

    let r = await client.post(`/admin/prompts/${pid}/answers`, {
      json: {
        display_text: "Appeal to authority",
        prior_count: 4,
        trivia: "Argumentum ab auctoritate",
        aliases: ["Argument from authority"],
      },
      headers: ADMIN,
    });
    expect(r.status).toBe(201);
    const created = r.body;
    expect([created.aliases, created.trivia]).toEqual([["argument from authority"], "Argumentum ab auctoritate"]);

    let clash = await client.post(`/admin/prompts/${pid}/answers`, { json: { display_text: "Strawman" }, headers: ADMIN });
    expect([clash.status, clash.body.error]).toEqual([409, "alias_conflict"]);
    expect(clash.body.detail).toBe("'strawman' already matches the answer 'Straw man'");
    clash = await client.patch(`/admin/answers/${created.id}`, { json: { aliases: ["Whataboutism"] }, headers: ADMIN });
    expect(clash.status).toBe(409);
    expect(clash.body.answer_id).not.toBe(created.id);
    const dup = await client.patch(`/admin/answers/${created.id}`, { json: { display_text: "Ad hominem" }, headers: ADMIN });
    expect(dup.status).toBe(409);

    // Renaming keeps the extra aliases and swaps the display alias.
    r = await client.patch(`/admin/answers/${created.id}`, {
      json: { display_text: "Appeal to expertise", prior_count: 6 },
      headers: ADMIN,
    });
    expect(r.status).toBe(200);
    expect([r.body.aliases, r.body.prior_count]).toEqual([["argument from authority"], 6]);
    r = await client.patch(`/admin/answers/${created.id}`, { json: { trivia: null, aliases: [] }, headers: ADMIN });
    expect([r.body.trivia, r.body.aliases]).toEqual([null, []]);

    // The old name no longer matches anything, so it can be used again.
    r = await client.post(`/admin/prompts/${pid}/answers`, { json: { display_text: "Appeal to authority" }, headers: ADMIN });
    expect(r.status).toBe(201);
    expect((await client.delete(`/admin/answers/${r.body.id}`, { headers: ADMIN })).status).toBe(204);
  });

  it("sets, changes and clears an answer's fixed points", async () => {
    const client = c.current;
    const pid = await promptId(client, "Test prompt 1");
    const straw = (await detailOf(client, pid)).answers.find((a: any) => a.display_text === "Straw man");
    expect(straw.points).toBeNull();

    let r = await client.post(`/admin/prompts/${pid}/answers`, { json: { display_text: "Appeal to pity", points: 85 }, headers: ADMIN });
    expect([r.status, r.body.points]).toEqual([201, 85]);
    const id = r.body.id;

    r = await client.patch(`/admin/answers/${id}`, { json: { points: 30 }, headers: ADMIN });
    expect([r.status, r.body.points]).toEqual([200, 30]);
    // A patch that doesn't mention points leaves them alone.
    r = await client.patch(`/admin/answers/${id}`, { json: { trivia: "Argumentum ad misericordiam" }, headers: ADMIN });
    expect(r.body.points).toBe(30);
    r = await client.patch(`/admin/answers/${id}`, { json: { points: null }, headers: ADMIN });
    expect(r.body.points).toBeNull();

    r = await client.patch(`/admin/answers/${id}`, { json: { points: 15 }, headers: ADMIN });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body.detail)).toContain("one of 10, 30, 60, 85, 100");
  });

  it("matches a renamed answer in play", async () => {
    const client = c.current;
    for (let i = 1; i <= 22; i++) {
      const pid = await promptId(client, `Test prompt ${i}`);
      const tu = (await detailOf(client, pid)).answers.find((a: any) => a.display_text === "Tu quoque");
      await client.patch(`/admin/answers/${tu.id}`, { json: { display_text: "You too" }, headers: ADMIN });
    }
    const me = await newPlayer(client);
    const { started } = await startToday(client, me);
    const play = `/plays/${started.play_id}`;
    await client.post(`${play}/prompts/1/serve`, { headers: me });
    const r = (await client.post(`${play}/prompts/1/answer`, { json: { text: "you too" }, headers: me })).body;
    expect([r.status, r.answer]).toEqual(["accepted", "You too"]);
  });

  it("won't delete played content", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { started } = await startToday(client, me);
    const play = `/plays/${started.play_id}`;
    const served = (await client.post(`${play}/prompts/1/serve`, { headers: me })).body;
    await client.post(`${play}/prompts/1/answer`, { json: { text: "Ad hominem" }, headers: me });

    const pid = await promptId(client, served.text);
    const detail = await detailOf(client, pid);
    expect(detail.played).toBe(true);
    const used = detail.answers.find((a: any) => a.display_text === "Ad hominem");
    const unused = detail.answers.find((a: any) => a.display_text === "Red herring");
    expect([used.played, unused.played]).toEqual([true, false]);

    let r = await client.delete(`/admin/prompts/${pid}`, { headers: ADMIN });
    expect([r.status, r.body.error]).toEqual([409, "prompt_in_use"]);
    r = await client.delete(`/admin/answers/${used.id}`, { headers: ADMIN });
    expect([r.status, r.body.error]).toEqual([409, "answer_in_use"]);
    expect((await client.delete(`/admin/answers/${unused.id}`, { headers: ADMIN })).status).toBe(204);
    r = await client.patch(`/admin/prompts/${pid}`, { json: { status: "retired" }, headers: ADMIN });
    expect(r.body.status).toBe("retired");
  });

  it("imports answers from CSV", async () => {
    const client = c.current;
    const pid = await promptId(client, "Test prompt 3");
    const url = `/admin/prompts/${pid}/answers/import`;
    let csv =
      "answer,score,trivia\n" +
      "Straw man,10,Knock down a scarecrow\n" + // trivia only -> update
      "Ad hominem,8\n" + // unchanged
      "strawman,10\n"; // the same answer again, through its alias
    let r = await client.post(url, { body: csv, headers: ADMIN });
    expect(r.status).toBe(422);
    expect([r.body.error, r.body.errors[0].line]).toEqual(["invalid_csv", 4]);
    expect(r.body.errors[0].message).toContain("same answer as line 2");
    const bad = await client.post(url, { body: "Straw man,lots\n", headers: ADMIN });
    expect(bad.status).toBe(422);
    expect(bad.body.errors).toEqual([{ line: 1, message: "score must be a whole number ≥ 0, got 'lots'" }]);
    let answers = (await detailOf(client, pid)).answers;
    expect(answers.find((a: any) => a.display_text === "Straw man").trivia).toBeNull();

    csv =
      "answer,score,trivia\n" +
      "STRAWMAN,12,Knock down a scarecrow\n" + // matched through the alias
      "Ad hominem,8\n" +
      'Appeal to nature,2,"Natural, therefore good"\n';
    r = await client.post(url, { params: { dry_run: "true" }, body: csv, headers: ADMIN });
    expect(r.status).toBe(200);
    const preview = r.body;
    expect(preview.dry_run).toBe(true);
    expect([preview.created, preview.updated, preview.unchanged]).toEqual([1, 1, 1]);
    expect(preview.rows.map((row: any) => [row.line, row.action, row.existing])).toEqual([
      [2, "update", "Straw man"],
      [3, "unchanged", null],
      [4, "create", null],
    ]);
    expect((await detailOf(client, pid)).answers).toHaveLength(5); // a dry run must not save anything

    r = await client.post(url, { body: csv, headers: ADMIN });
    expect([r.status, r.body.dry_run]).toEqual([200, false]);
    answers = (await detailOf(client, pid)).answers;
    const byText = Object.fromEntries(answers.map((a: any) => [a.display_text, a]));
    expect([byText["Straw man"].prior_count, byText["Straw man"].trivia]).toEqual([12, "Knock down a scarecrow"]);
    expect([byText["Appeal to nature"].trivia, byText["Appeal to nature"].prior_count]).toEqual([
      "Natural, therefore good",
      2,
    ]);
    expect(byText["Appeal to nature"].aliases).toEqual([]);

    // The new answer matches in play through its display text.
    // A blank trivia cell keeps what is there.
    await client.post(url, { body: "Straw man,12,\n", headers: ADMIN });
    answers = (await detailOf(client, pid)).answers;
    expect(answers.find((a: any) => a.display_text === "Straw man").trivia).toBe("Knock down a scarecrow");

    expect((await client.post("/admin/prompts/999999/answers/import", { body: "A,1\n", headers: ADMIN })).status).toBe(404);
  });
});

describe("YAML import", () => {
  const c = useClient();

  it("sets trivia", async () => {
    const client = c.current;
    const doc = "prompts:\n  - text: Trivia prompt\n    answers:\n      - {text: One, trivia: The first}\n      - Two\n";
    expect((await client.post("/admin/prompts/import", { body: doc, headers: ADMIN })).status).toBe(200);
    const pid = await promptId(client, "Trivia prompt");
    const answers = Object.fromEntries((await detailOf(client, pid)).answers.map((a: any) => [a.display_text, a]));
    expect([answers.One.trivia, answers.Two.trivia]).toEqual(["The first", null]);
  });
});
