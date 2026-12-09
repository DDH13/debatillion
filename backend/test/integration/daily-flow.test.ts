import { describe, expect, it } from "vitest";
import { ADMIN, FALLACIES, loadContent, newPlayer, startToday, useClient } from "../helpers";

describe("daily flow", () => {
  const c = useClient({ content: true });

  it("plays a full daily", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { today, started } = await startToday(client, me);
    expect([today.number, today.prompt_count, today.played]).toEqual([1, 7, false]);
    expect(started.counts_for_streak).toBe(true);
    const play = `/plays/${started.play_id}`;

    // Prompt 1: a wrong answer is refused, the clock keeps running, a typo gets a suggestion.
    const served = (await client.post(`${play}/prompts/1/serve`, { headers: me })).body;
    expect(served.seconds_remaining).toBe(25);
    expect(served.outcome).toBe("pending");
    expect(served.text).toMatch(/^Test prompt/);
    expect(served.rules_note).toBe("test");

    let r = (await client.post(`${play}/prompts/1/answer`, { json: { text: "Appeal to the moon" }, headers: me })).body;
    expect([r.status, r.seconds_remaining]).toEqual(["rejected", 25]);

    client.clock.advance({ seconds: 5 });
    const reserved = (await client.post(`${play}/prompts/1/serve`, { headers: me })).body;
    expect(reserved.served_at).toBe(served.served_at); // re-serving must not reset the clock
    expect(reserved.seconds_remaining).toBe(20);

    r = (await client.post(`${play}/prompts/1/answer`, { json: { text: "Strw man" }, headers: me })).body;
    expect([r.status, r.suggestion]).toEqual(["suggestion", "Straw man"]);
    const suggestionId = r.suggestion_answer_id;

    // Confirming some other answer id is refused: confirms must match what was typed.
    const bad = await client.post(`${play}/prompts/1/answer`, {
      json: { text: "Strw man", confirm_answer_id: suggestionId + 1 },
      headers: me,
    });
    expect(bad.body.status).toBe("rejected");

    r = (
      await client.post(`${play}/prompts/1/answer`, {
        json: { text: "Strw man", confirm_answer_id: suggestionId },
        headers: me,
      })
    ).body;
    expect([r.status, r.answer, r.tier, r.points, r.provisional]).toEqual([
      "accepted",
      "Straw man",
      "stock_argument",
      10,
      true,
    ]);

    const again = await client.post(`${play}/prompts/1/answer`, { json: { text: "Ad hominem" }, headers: me });
    expect([again.status, again.body.error]).toEqual([409, "already_resolved"]);

    // Prompt 2: pass.
    await client.post(`${play}/prompts/2/serve`, { headers: me });
    expect((await client.post(`${play}/prompts/2/pass`, { headers: me })).body).toEqual({ outcome: "passed" });

    // Prompt 3: time out (25 s + 2 s grace).
    await client.post(`${play}/prompts/3/serve`, { headers: me });
    client.clock.advance({ seconds: 26 });
    const lateButInGrace = (await client.post(`${play}/prompts/3/answer`, { json: { text: "nonsense" }, headers: me })).body;
    expect([lateButInGrace.status, lateButInGrace.seconds_remaining]).toEqual(["rejected", 0]);
    client.clock.advance({ seconds: 2 });
    r = (await client.post(`${play}/prompts/3/answer`, { json: { text: "Tu quoque" }, headers: me })).body;
    expect(r.status).toBe("timed_out");

    // Prompts 4-7: a rare answer through an alias.
    for (let pos = 4; pos <= 7; pos++) {
      await client.post(`${play}/prompts/${pos}/serve`, { headers: me });
      r = (await client.post(`${play}/prompts/${pos}/answer`, { json: { text: "whataboutism" }, headers: me })).body;
      expect([r.status, r.answer, r.tier]).toEqual(["accepted", "Tu quoque", "esoteric_theory"]); // rare thanks to the priors
    }

    const results = (await client.post(`${play}/finish`, { headers: me })).body;
    expect(results.total_points).toBe(10 + 4 * 85);
    expect(results.prompts.map((p: any) => p.outcome)).toEqual([
      "answered",
      "passed",
      "timed_out",
      "answered",
      "answered",
      "answered",
      "answered",
    ]);
    expect(results.prompts[0].your_answer).toBe("Straw man");
    expect(results.prompts[0].gem).toBe("Red herring");
    expect(results.prompts[0].top_answers).toEqual([{ answer: "Straw man", count: 1, share: 1 }]);
    expect(results.share_text).toBe("Debatillion #1 ⬜⬛⬛🟪🟪🟪🟪 350 pts 🔥1");
    expect(results.share_text).not.toContain("Straw man");
    expect(results.streak).toBe(1);

    // Finishing is idempotent and results stay available.
    expect((await client.post(`${play}/finish`, { headers: me })).status).toBe(200);
    expect((await client.get(`${play}/results`, { headers: me })).body.total_points).toBe(350);

    const log = (await client.get("/me/logbook", { headers: me })).body;
    expect(log).toEqual({
      current_streak: 1,
      best_streak: 1,
      rounds_played: 1,
      average_points: 350,
      best_points: 350,
      last_daily_date: "2026-03-10",
    });
    const todayAfter = (await client.get("/rounds/today", { headers: me })).body;
    expect([todayAfter.played, todayAfter.finished]).toEqual([true, true]);
  });

  it("rejects a second play of the daily", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { today, started } = await startToday(client, me);
    const r = await client.post(`/rounds/${today.id}/plays`, { headers: me });
    expect(r.status).toBe(409);
    expect([r.body.error, r.body.play_id]).toEqual(["already_played", started.play_id]);
  });

  it("serves prompts in order, each resolved first", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { started } = await startToday(client, me);
    const play = `/plays/${started.play_id}`;
    expect((await client.post(`${play}/prompts/2/serve`, { headers: me })).body.error).toBe("out_of_order");
    await client.post(`${play}/prompts/1/serve`, { headers: me });
    expect((await client.post(`${play}/prompts/2/serve`, { headers: me })).body.error).toBe("prompt_open");
    expect((await client.post(`${play}/finish`, { headers: me })).status).toBe(409);
    expect((await client.get(`${play}/results`, { headers: me })).status).toBe(409);
    expect((await client.post(`${play}/prompts/8/serve`, { headers: me })).status).toBe(404);
    // An expired prompt is resolved lazily when the next one is served.
    client.clock.advance({ seconds: 60 });
    expect((await client.post(`${play}/prompts/2/serve`, { headers: me })).status).toBe(200);
  });

  it("keeps other players out of my play", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const other = await newPlayer(client);
    const { started } = await startToday(client, me);
    expect((await client.post(`/plays/${started.play_id}/prompts/1/serve`, { headers: other })).status).toBe(404);
    const anon = await client.get("/rounds/today");
    expect([anon.status, anon.body]).toEqual([401, { detail: "Missing bearer token" }]);
    const unknown = await client.get("/rounds/today", { headers: { Authorization: "Bearer nope" } });
    expect([unknown.status, unknown.body]).toEqual([401, { detail: "Unknown token" }]);
  });

  it("validates path parameters", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    expect((await client.post("/plays/not-a-uuid/prompts/1/serve", { headers: me })).status).toBe(422);
    expect((await client.get("/rounds/abc", { headers: me })).status).toBe(422);
  });

  it("archive plays don't change the streak", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    let r = await client.post("/admin/rounds/schedule", { params: { days: "3" }, headers: ADMIN });
    expect(r.body.created.map((x: any) => x.number)).toEqual([1, 2, 3]);
    // Future rounds are hidden.
    expect((await client.get("/rounds/2", { headers: me })).status).toBe(404);

    let { started } = await startToday(client, me);
    let play = `/plays/${started.play_id}`;
    for (let pos = 1; pos <= 7; pos++) {
      await client.post(`${play}/prompts/${pos}/serve`, { headers: me });
      await client.post(`${play}/prompts/${pos}/pass`, { headers: me });
    }
    await client.post(`${play}/finish`, { headers: me });

    // Skip day 2; on day 3, play day 2 from the archive.
    client.clock.advance({ days: 2 });
    const archive = (await client.get("/archive", { headers: me })).body;
    expect(archive.items.map((i: any) => [i.number, i.played])).toEqual([
      [2, false],
      [1, true],
    ]);
    const day2 = archive.items[0];
    started = (await client.post(`/rounds/${day2.id}/plays`, { headers: me })).body;
    expect(started.counts_for_streak).toBe(false);
    play = `/plays/${started.play_id}`;
    for (let pos = 1; pos <= 7; pos++) {
      await client.post(`${play}/prompts/${pos}/serve`, { headers: me });
      await client.post(`${play}/prompts/${pos}/answer`, { json: { text: "Straw man" }, headers: me });
    }
    const results = (await client.post(`${play}/finish`, { headers: me })).body;
    expect(results.share_text.startsWith("Debatillion #2 (archive) ⬜⬜⬜⬜⬜⬜⬜ 70 pts")).toBe(true);
    expect(results.streak).toBeNull();

    const log = (await client.get("/me/logbook", { headers: me })).body;
    expect(log.last_daily_date).toBe("2026-03-10");
    expect([log.current_streak, log.best_streak]).toEqual([0, 1]);
    expect([log.rounds_played, log.best_points, log.average_points]).toEqual([2, 70, 35]);

    // Today's daily (round 3) restarts the streak at 1.
    ({ started } = await startToday(client, me));
    play = `/plays/${started.play_id}`;
    for (let pos = 1; pos <= 7; pos++) {
      await client.post(`${play}/prompts/${pos}/serve`, { headers: me });
      await client.post(`${play}/prompts/${pos}/pass`, { headers: me });
    }
    expect((await client.post(`${play}/finish`, { headers: me })).body.streak).toBe(1);

    // 22 test prompts: only one unused one is left.
    client.clock.advance({ days: 1 });
    r = await client.post("/admin/rounds/schedule", { params: { days: "1" }, headers: ADMIN });
    expect(r.body.warning).not.toBeNull();
  });

  it("no round when content runs out", async () => {
    const client = c.current;
    // useClient loaded content; this test needs an empty database.
    const { resetDb } = await import("../helpers");
    await resetDb();
    const me = await newPlayer(client);
    const r = await client.get("/rounds/today", { headers: me });
    expect([r.status, r.body.error]).toEqual([503, "no_round"]);
  });

  it("finds rounds by number", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const today = (await client.get("/rounds/today", { headers: me })).body;
    expect((await client.get("/rounds/1", { headers: me })).body.id).toBe(today.id);
    expect((await client.get("/rounds/99", { headers: me })).status).toBe(404);
  });

  it("never scores a late answer", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { started } = await startToday(client, me);
    const play = `/plays/${started.play_id}`;
    await client.post(`${play}/prompts/1/serve`, { headers: me });
    client.clock.advance({ seconds: 40 });
    let r = await client.post(`${play}/prompts/1/answer`, { json: { text: "Straw man" }, headers: me });
    expect(r.body.status).toBe("timed_out");
    // Passing after the deadline also records a timeout, not a pass.
    await client.post(`${play}/prompts/2/serve`, { headers: me });
    client.clock.advance({ seconds: 40 });
    expect((await client.post(`${play}/prompts/2/pass`, { headers: me })).body).toEqual({ outcome: "timed_out" });
    r = await client.post(`${play}/prompts/2/answer`, { json: { text: "Straw man" }, headers: me });
    expect(r.body.outcome).toBe("timed_out");
  });

  it("records the client's pass at the deadline as a timeout, and an early pass as a pass", async () => {
    const client = c.current;
    const me = await newPlayer(client);
    const { started } = await startToday(client, me);
    const play = `/plays/${started.play_id}`;
    // The clock ran out: the client passes inside the grace window.
    await client.post(`${play}/prompts/1/serve`, { headers: me });
    client.clock.advance({ seconds: 25.5 });
    expect((await client.post(`${play}/prompts/1/pass`, { headers: me })).body).toEqual({ outcome: "timed_out" });
    // A pass with time left is a pass.
    await client.post(`${play}/prompts/2/serve`, { headers: me });
    client.clock.advance({ seconds: 24 });
    expect((await client.post(`${play}/prompts/2/pass`, { headers: me })).body).toEqual({ outcome: "passed" });
  });
});

describe("streaks across days", () => {
  const c = useClient();

  it("builds a streak over consecutive dailies", async () => {
    const client = c.current;
    await loadContent({
      prompts: Array.from({ length: 14 }, (_, i) => ({ text: `Streak prompt ${i}`, answers: FALLACIES })),
    });
    const me = await newPlayer(client);
    for (let day = 0; day < 2; day++) {
      const { started } = await startToday(client, me);
      const play = `/plays/${started.play_id}`;
      for (let pos = 1; pos <= 7; pos++) {
        await client.post(`${play}/prompts/${pos}/serve`, { headers: me });
        await client.post(`${play}/prompts/${pos}/pass`, { headers: me });
      }
      const results = (await client.post(`${play}/finish`, { headers: me })).body;
      expect(results.streak).toBe(day + 1);
      expect(results.share_text.endsWith(`🔥${day + 1}`)).toBe(true);
      client.clock.advance({ days: 1 });
    }
    expect((await client.get("/me/logbook", { headers: me })).body.best_streak).toBe(2);
  });
});
