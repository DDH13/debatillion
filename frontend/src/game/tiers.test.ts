import { describe, it, expect } from "vitest";
import { TIERS, tierInfo, maxPoints, MISS } from "./tiers";

describe("tiers", () => {
  it("matches the backend table", () => {
    expect(TIERS.map((t) => [t.key, t.label, t.points, t.square])).toEqual([
      ["stock_argument", "Stock Argument", 10, "⬜"],
      ["fine_point", "Fine Point", 30, "🟩"],
      ["rare_rebuttal", "Rare Rebuttal", 60, "🟦"],
      ["esoteric_theory", "Esoteric Theory", 85, "🟪"],
      ["silver_bullet", "Silver Bullet", 100, "🟨"],
    ]);
  });
  it("looks up by key and falls back to miss", () => {
    expect(tierInfo("esoteric_theory").color).toBe("#b07bff");
    expect(tierInfo(null)).toBe(MISS);
    expect(tierInfo("unknown")).toBe(MISS);
    expect(MISS.square).toBe("⬛");
  });
  it("gives every tier, and a miss, its own quip", () => {
    const quips = [...TIERS, MISS].map((t) => t.quip);
    expect(quips.every((q) => q.length > 0)).toBe(true);
    expect(new Set(quips).size).toBe(quips.length);
  });
  it("computes the podium", () => {
    expect(maxPoints(7)).toBe(700);
    expect(maxPoints(3)).toBe(300);
  });
});
