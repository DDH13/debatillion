// Hand-picking each day's prompts (services/schedule.ts).
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ADMIN, newPlayer, startToday, useClient } from "../helpers";

const TODAY = "2026-03-10";

describe("admin schedule", () => {
  const c = useClient({ content: true });
  const ids = async (status = "approved") =>
    (await env.DB.prepare("SELECT id FROM prompts WHERE status = ? ORDER BY id").bind(status).all<{ id: number }>()).results.map(
      (r) => r.id,
    );
  const put = (date: string, prompt_ids: number[]) =>
    c.current.put(`/admin/schedule/${date}`, { json: { prompt_ids }, headers: ADMIN });
  const day = async (date: string) =>
    (await c.current.get("/admin/schedule", { params: { from: date, to: date }, headers: ADMIN })).body.days[0];

  it("lists every day in the range, with empty days", async () => {
    const r = await c.current.get("/admin/schedule", { headers: ADMIN });
    expect(r.status).toBe(200);
    expect(r.body.today).toBe(TODAY);
    expect(r.body.days).toHaveLength(36); // a week back to four weeks ahead
    expect(r.body.days[7]).toEqual({ date: TODAY, round_id: null, number: null, plays: 0, editable: true, prompts: [] });
    expect(r.body.days[0].editable).toBe(false); // in the past
  });

  it("sets a day's prompts in order, then replaces them", async () => {
    const [a, b, c2, d] = await ids();
    let r = await put("2026-03-12", [c2, a, b]);
    expect(r.status).toBe(200);
    expect(r.body.days[0]).toMatchObject({ date: "2026-03-12", number: 1, editable: true });
    expect(r.body.days[0].prompts.map((p: any) => [p.position, p.prompt_id])).toEqual([[1, c2], [2, a], [3, b]]);
    expect(r.body.prompt_days[c2]).toEqual(["2026-03-12"]);

    r = await put("2026-03-12", [d]);
    expect(r.body.days[0].prompts.map((p: any) => p.prompt_id)).toEqual([d]);
    expect(r.body.days[0].number).toBe(1);
  });

  it("keeps round numbers in date order", async () => {
    const [a, b] = await ids();
    await put("2026-03-14", [a]);
    await put("2026-03-11", [b]);
    expect([(await day("2026-03-11")).number, (await day("2026-03-14")).number]).toEqual([1, 2]);
    const r = await c.current.delete("/admin/schedule/2026-03-11", { headers: ADMIN });
    expect(r.status).toBe(204);
    expect(await day("2026-03-11")).toMatchObject({ round_id: null, prompts: [] });
    expect((await day("2026-03-14")).number).toBe(1);
  });

  it("plays the picked prompts", async () => {
    const client = c.current;
    const [, , pick] = await ids();
    await put(TODAY, [pick]);
    const player = await newPlayer(client);
    const { today, started } = await startToday(client, player);
    expect(today.prompt_count).toBe(1);
    const served = await client.post(`/plays/${started.play_id}/prompts/1/serve`, { headers: player });
    const text = await env.DB.prepare("SELECT text FROM prompts WHERE id = ?").bind(pick).first<string>("text");
    expect([served.status, served.body.text]).toEqual([200, text]);
  });

  it("locks a day once a play has started, and past days", async () => {
    const client = c.current;
    const [a, b] = await ids();
    await put(TODAY, [a]);
    await startToday(client, await newPlayer(client));
    expect(await day(TODAY)).toMatchObject({ plays: 1, editable: false });

    let r = await put(TODAY, [b]);
    expect([r.status, r.body.error]).toEqual([409, "round_locked"]);
    r = await client.delete(`/admin/schedule/${TODAY}`, { headers: ADMIN });
    expect(r.status).toBe(409);
    r = await put("2026-03-09", [b]);
    expect([r.status, r.body.detail]).toEqual([409, expect.stringMatching(/in the past/)]);
    // Later days keep numbering after the started round.
    await put("2026-03-11", [b]);
    expect((await day("2026-03-11")).number).toBe(2);
  });

  it("rejects bad picks", async () => {
    const [a] = await ids();
    const [draft] = await ids("draft");
    expect((await put(TODAY, [])).status).toBe(422);
    expect((await put(TODAY, [a, a])).body.detail).toMatch(/only appear once/);
    expect((await put(TODAY, [1, 2, 3, 4, 5, 6, 7, 8])).body.detail).toMatch(/1 to 7 prompts/);
    expect((await put(TODAY, [9999])).body.detail).toMatch(/No prompt with id 9999/);
    expect((await put(TODAY, [draft])).body.detail).toMatch(/Only approved prompts.*draft/);
    expect((await c.current.put("/admin/schedule/2026-02-30", { json: { prompt_ids: [a] }, headers: ADMIN })).status).toBe(422);
    expect((await c.current.get("/admin/schedule")).status).toBe(403);
  });

  it("replaces a round the scheduler already made", async () => {
    const client = c.current;
    await client.post("/admin/rounds/schedule", { params: { days: "2" }, headers: ADMIN });
    expect((await day("2026-03-11")).prompts).toHaveLength(7);
    const [a] = await ids();
    await put("2026-03-11", [a]);
    expect((await day("2026-03-11")).prompts.map((p: any) => p.prompt_id)).toEqual([a]);
    expect([(await day(TODAY)).number, (await day("2026-03-11")).number]).toEqual([1, 2]);
  });
});
