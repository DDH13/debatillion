import { describe, it, expect } from "vitest";
import { FLOOR_Y, REVEAL_HOLD_MS, REVEAL_RISE_MS, revealFrame, revealTarget, stepTop, tickedPoints } from "./reveal";
import { TIERS } from "./tiers";

describe("reveal: the climb to the podium", () => {
  it("climbs one step per tier, higher tiers further", () => {
    const targets = TIERS.map((t) => revealTarget(t.key));
    expect(targets).toEqual([1, 2, 3, 4, 5]);
    expect(revealTarget("nope")).toBe(0);
  });

  it("starts on the floor, walking", () => {
    const f = revealFrame(0, "rare_rebuttal");
    expect(f).toMatchObject({ s: 0, step: 0, pose: "walk", y: FLOOR_Y, done: false });
  });

  it("arrives exactly on its tier's step at the end of the climb", () => {
    for (const [i, t] of TIERS.entries()) {
      const f = revealFrame(REVEAL_RISE_MS, t.key);
      expect(f.s).toBe(i + 1);
      expect(f.step).toBe(i + 1);
      expect(f.pose).toBe("arrive");
      expect(f.y).toBe(stepTop(i + 1));
    }
  });

  it("never climbs down, and only rises while hopping", () => {
    let prev = revealFrame(0, "silver_bullet");
    for (let ms = 10; ms <= REVEAL_RISE_MS + REVEAL_HOLD_MS; ms += 10) {
      const f = revealFrame(ms, "silver_bullet");
      expect(f.y).toBeLessThanOrEqual(prev.y); // screen y: smaller is higher
      expect(f.step).toBeGreaterThanOrEqual(prev.step);
      if (f.y < prev.y) expect(["hop", "arrive"]).toContain(f.pose);
      prev = f;
    }
  });

  it("slows as it nears its tier", () => {
    const at = (p: number) => revealFrame(REVEAL_RISE_MS * p, "esoteric_theory").s;
    expect(at(0.25) - at(0)).toBeGreaterThan(at(1) - at(0.75));
  });

  it("takes the same time whatever the tier, then holds before it is done", () => {
    for (const t of TIERS) {
      expect(revealFrame(REVEAL_RISE_MS, t.key).done).toBe(false);
      expect(revealFrame(REVEAL_RISE_MS + REVEAL_HOLD_MS, t.key).done).toBe(true);
    }
    expect(revealFrame(REVEAL_RISE_MS * 0.5, "stock_argument").step).toBe(0);
  });

  it("ticks the votes up step by step to the final points", () => {
    const idx = 3; // esoteric_theory: 4 steps
    const seen = [0, 1, 2, 3, 4].map((step) => tickedPoints(step, 85, idx));
    expect(seen[0]).toBe(0);
    expect(seen[4]).toBe(85);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
  });
});
