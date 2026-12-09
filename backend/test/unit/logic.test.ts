import { describe, expect, it } from "vitest";
import { pyRound } from "../../src/services/errors";
import { normalize } from "../../src/services/normalize";
import {
  BEST_SPEAKER,
  COMMON_GROUND,
  DEEP_CUT,
  FAIR_POINT,
  RARE_REBUTTAL,
  scoreAnswer,
  STRONG_CASE,
  TIERS,
  tierFor,
} from "../../src/services/scoring";
import { shareText, squares } from "../../src/services/share";
import { applyDailyFinish, displayedStreak, type StreakState } from "../../src/services/streaks";

describe("normalize", () => {
  it.each([
    ["Straw Man", "straw man"],
    ["  straw   man  ", "straw man"],
    ["The Gettysburg Address!", "gettysburg address"],
    ["A Few Good Men", "few good men"],
    ["an Ad Hominem", "ad hominem"],
    ["Schrödinger's cat", "schrodinger s cat"],
    ["Peña-Nieto", "pena nieto"],
    ["L&H", "l and h"],
    ["STRASSE", "strasse"],
    ["Dáil Éireann", "dail eireann"],
    ["snake_case", "snake case"],
    ["The", "the"], // a lone article is kept, not erased
    ["Mr. Smith Goes to Washington", "mr smith goes to washington"],
    ["...", ""],
    ["", ""],
  ])("%j -> %j", (raw, expected) => {
    expect(normalize(raw)).toBe(expected);
  });

  it("only strips leading articles", () => {
    expect(normalize("Ain't I a Woman?")).toBe("ain t i a woman");
  });
});

describe("scoring", () => {
  it.each([
    [0.0, COMMON_GROUND],
    [0.3999, COMMON_GROUND],
    [0.4, FAIR_POINT],
    [0.5999, FAIR_POINT],
    [0.6, STRONG_CASE],
    [0.7999, STRONG_CASE],
    [0.8, RARE_REBUTTAL],
    [0.9199, RARE_REBUTTAL],
    [0.92, DEEP_CUT],
    [0.9799, DEEP_CUT],
    [0.98, BEST_SPEAKER],
    [1.0, BEST_SPEAKER],
  ])("tier boundary %d", (percentile, tier) => {
    expect(tierFor(percentile)).toBe(tier);
  });

  it("has the tier points, labels and squares", () => {
    expect(TIERS.map((t) => t.points)).toEqual([10, 15, 30, 60, 85, 100]);
    expect(TIERS.map((t) => t.label)).toEqual([
      "Common Ground",
      "Fair Point",
      "Strong Case",
      "Rare Rebuttal",
      "Deep Cut",
      "Best Speaker",
    ]);
    expect(new Set(TIERS.map((t) => t.square)).size).toBe(6);
  });

  const DIST = new Map([
    [1, 100],
    [2, 50],
    [3, 30],
    [4, 15],
    [5, 4],
    [6, 1],
  ]); // sums to 200

  it.each([
    [1, COMMON_GROUND, 0.0],
    [2, FAIR_POINT, 0.5],
    [3, STRONG_CASE, 0.75],
    [4, RARE_REBUTTAL, 0.9],
    [5, DEEP_CUT, 0.975],
    [6, BEST_SPEAKER, 0.995],
  ])("scores answer %d by rarity", (answerId, tier, percentile) => {
    const score = scoreAnswer(DIST, answerId, 200, 30);
    expect(score.tier).toBe(tier);
    expect(score.percentile).toBeCloseTo(percentile);
    expect(score.points).toBe(tier.points);
    expect(score.provisional).toBe(false);
  });

  it("gives ties the same tier", () => {
    const dist = new Map([
      [1, 10],
      [2, 10],
      [3, 1],
    ]);
    expect(scoreAnswer(dist, 1, 21, 0).tier).toBe(COMMON_GROUND);
    expect(scoreAnswer(dist, 2, 21, 0).tier).toBe(COMMON_GROUND);
    expect(scoreAnswer(dist, 3, 21, 0).percentile).toBeCloseTo(20 / 21);
  });

  it("is provisional and capped at Deep Cut below min_sample", () => {
    const score = scoreAnswer(DIST, 6, 29, 30);
    expect(score.provisional).toBe(true);
    expect(score.tier).toBe(DEEP_CUT);
  });

  it("gives a fair start through priors", () => {
    const dist = new Map([
      [1, 20],
      [2, 10],
      [3, 1],
    ]);
    expect(scoreAnswer(dist, 3, 1, 30).tier).toBe(DEEP_CUT);
  });

  it("handles an empty distribution", () => {
    expect(scoreAnswer(new Map(), 1, 0, 30).tier).toBe(COMMON_GROUND);
  });
});

describe("streaks", () => {
  const D = "2026-03-10";
  const stats = (s: Partial<StreakState> = {}): StreakState => ({
    current_streak: 0,
    best_streak: 0,
    last_daily_date: null,
    ...s,
  });

  it("starts a streak on the first daily", () => {
    expect(applyDailyFinish(stats(), D)).toEqual({ current_streak: 1, best_streak: 1, last_daily_date: D });
  });

  it("extends on consecutive days", () => {
    const next = applyDailyFinish(stats({ current_streak: 4, best_streak: 4, last_daily_date: "2026-03-09" }), D);
    expect([next?.current_streak, next?.best_streak]).toEqual([5, 5]);
  });

  it("resets after a gap but keeps the best", () => {
    const next = applyDailyFinish(stats({ current_streak: 4, best_streak: 6, last_daily_date: "2026-03-07" }), D);
    expect([next?.current_streak, next?.best_streak]).toEqual([1, 6]);
  });

  it("doesn't count the same day twice", () => {
    expect(applyDailyFinish(stats({ current_streak: 3, best_streak: 3, last_daily_date: D }), D)).toBeNull();
  });

  it("shows a streak until the end of the next day", () => {
    const s = stats({ current_streak: 3, best_streak: 3, last_daily_date: D });
    expect(displayedStreak(s, D)).toBe(3);
    expect(displayedStreak(s, "2026-03-11")).toBe(3);
    expect(displayedStreak(s, "2026-03-12")).toBe(0);
    expect(displayedStreak(stats(), D)).toBe(0);
  });
});

describe("share text", () => {
  it("has one square per prompt and the streak", () => {
    const keys = ["rare_rebuttal", "strong_case", null, "deep_cut", "best_speaker", "fair_point", "common_ground"];
    expect(shareText("Debatillion #42", keys, 385, 5)).toBe("Debatillion #42 🟨🟦⬛🟥🟪🟩⬜ 385 pts 🔥5");
  });

  it("has no flame without a streak", () => {
    expect(shareText("Debatillion Unlimited", [null, null], 0)).toBe("Debatillion Unlimited ⬛⬛ 0 pts");
    expect(shareText("Debatillion #1", ["common_ground"], 10, 0)).not.toContain("🔥");
  });

  it("squares", () => {
    expect(squares(Array(7).fill("common_ground"))).toBe("⬜".repeat(7));
  });
});

describe("pyRound", () => {
  it("rounds like Python, ties to even on exact binary ties", () => {
    expect(pyRound(1 / 3, 4)).toBe(0.3333);
    expect(pyRound(0.03125, 4)).toBe(0.0312);
    expect(pyRound(0.09375, 4)).toBe(0.0938);
    expect(pyRound(2 / 3, 4)).toBe(0.6667);
    expect(pyRound(35, 1)).toBe(35);
    expect(pyRound(0.25, 1)).toBe(0.2);
  });
});
