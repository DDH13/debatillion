import { describe, it, expect } from "vitest";
import { TIERS, tierInfo, maxPoints, MISS } from "./tiers";

describe("tiers", () => {
  it("matches the backend table", () => {
    expect(TIERS.map((t) => [t.key, t.label, t.points, t.square])).toEqual([
      ["common_ground", "Common Ground", 10, "⬜"],
      ["fair_point", "Fair Point", 15, "🟩"],
      ["strong_case", "Strong Case", 30, "🟦"],
      ["rare_rebuttal", "Rare Rebuttal", 60, "🟨"],
      ["deep_cut", "Deep Cut", 85, "🟥"],
      ["best_speaker", "Best Speaker", 100, "🟪"],
    ]);
  });
  it("looks up by key and falls back to miss", () => {
    expect(tierInfo("deep_cut").color).toBe("#ff5252");
    expect(tierInfo(null)).toBe(MISS);
    expect(tierInfo("unknown")).toBe(MISS);
    expect(MISS.square).toBe("⬛");
  });
  it("computes the podium", () => {
    expect(maxPoints(7)).toBe(700);
    expect(maxPoints(3)).toBe(300);
  });
});
