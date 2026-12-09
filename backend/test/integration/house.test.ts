import { describe, expect, it } from "vitest";
import { HOUSE_BUCKETS, houseStanding } from "../../src/services/gameplay";
import { newPlayer, startToday, useClient, type Client } from "../helpers";

/** Plays today's daily: answers prompt 1 with `answer` (or passes it), passes the rest. */
async function play(client: Client, answer: string | null) {
  const me = await newPlayer(client);
  const { started } = await startToday(client, me);
  const base = `/plays/${started.play_id}`;
  for (let pos = 1; pos <= 7; pos++) {
    await client.post(`${base}/prompts/${pos}/serve`, { headers: me });
    if (pos === 1 && answer) await client.post(`${base}/prompts/1/answer`, { json: { text: answer }, headers: me });
    else await client.post(`${base}/prompts/${pos}/pass`, { headers: me });
  }
  await client.post(`${base}/finish`, { headers: me });
  return { me, base };
}

describe("the house: standing among the round's players", () => {
  const c = useClient({ content: true });

  it("is alone, and better than nobody, for the first finisher", async () => {
    const client = c.current;
    const { me, base } = await play(client, "Tu quoque");
    const r = (await client.get(`${base}/results`, { headers: me })).body;
    expect(r.house.players).toBe(1);
    expect(r.house.better_than).toBe(0);
    expect(r.house.buckets).toHaveLength(HOUSE_BUCKETS);
    expect(r.house.buckets.reduce((a: number, b: number) => a + b, 0)).toBe(1);
  });

  it("ranks each finisher against the others", async () => {
    const client = c.current;
    const low = await play(client, null);
    const high = await play(client, "Tu quoque");
    const mid = await play(client, "Straw man");
    const get = async (p: { me: Record<string, string>; base: string }) =>
      (await client.get(`${p.base}/results`, { headers: p.me })).body;
    const [l, h, m] = [await get(low), await get(high), await get(mid)];
    expect(l.total_points).toBe(0);
    expect(h.total_points).toBeGreaterThan(m.total_points);
    expect(m.total_points).toBeGreaterThan(0);
    expect([l.house.players, h.house.players, m.house.players]).toEqual([3, 3, 3]);
    expect(l.house.better_than).toBe(0);
    expect(m.house.better_than).toBe(0.5);
    expect(h.house.better_than).toBe(1);
    expect(h.house.buckets).toEqual(m.house.buckets);
    expect(h.house.buckets[0]).toBeGreaterThanOrEqual(1);
  });
});

describe("houseStanding", () => {
  it("bins totals over the round's maximum, the top score in the last bin", () => {
    const s = houseStanding(
      [
        { t: 0, n: 2 },
        { t: 349, n: 1 },
        { t: 700, n: 1 },
      ],
      349,
      7,
    );
    expect(s.players).toBe(4);
    expect(s.better_than).toBe(0.6667);
    expect(s.buckets[0]).toBe(2);
    expect(s.buckets[6]).toBe(1);
    expect(s.buckets[HOUSE_BUCKETS - 1]).toBe(1);
  });

  it("counts ties as not beaten", () => {
    expect(houseStanding([{ t: 100, n: 3 }], 100, 7).better_than).toBe(0);
  });
});
