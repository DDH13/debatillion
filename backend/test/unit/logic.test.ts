import { describe, expect, it } from "vitest";
import { pyRound } from "../../src/services/errors";
import { normalize } from "../../src/services/normalize";
import {
  ESOTERIC_THEORY,
  FINE_POINT,
  RARE_REBUTTAL,
  scoreAnswer,
  SILVER_BULLET,
  STOCK_ARGUMENT,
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
    [0.0, STOCK_ARGUMENT],
    [0.3999, STOCK_ARGUMENT],
    [0.4, FINE_POINT],
    [0.6999, FINE_POINT],
    [0.7, RARE_REBUTTAL],
    [0.8999, RARE_REBUTTAL],
    [0.9, ESOTERIC_THEORY],
    [0.9799, ESOTERIC_THEORY],
    [0.98, SILVER_BULLET],
    [1.0, SILVER_BULLET],
  ])("tier boundary %d", (percentile, tier) => {
    expect(tierFor(percentile)).toBe(tier);
  });

  it("has the tier points, labels and squares", () => {
    expect(TIERS.map((t) => t.points)).toEqual([10, 30, 60, 85, 100]);
    expect(TIERS.map((t) => t.label)).toEqual([
      "Stock Argument",
      "Fine Point",
      "Rare Rebuttal",
      "Esoteric Theory",
      "Silver Bullet",
    ]);
    expect(new Set(TIERS.map((t) => t.square)).size).toBe(5);
  });

  const DIST = new Map([
    [1, 100],
    [2, 60],
    [3, 30],
    [4, 8],
    [5, 2],
  ]); // sums to 200

  it.each([
    [1, STOCK_ARGUMENT, 0.0],
    [2, FINE_POINT, 0.5],
    [3, RARE_REBUTTAL, 0.8],
    [4, ESOTERIC_THEORY, 0.95],
    [5, SILVER_BULLET, 0.99],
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
    expect(scoreAnswer(dist, 1, 21, 0).tier).toBe(STOCK_ARGUMENT);
    expect(scoreAnswer(dist, 2, 21, 0).tier).toBe(STOCK_ARGUMENT);
    expect(scoreAnswer(dist, 3, 21, 0).percentile).toBeCloseTo(20 / 21);
  });

  it("is provisional and capped at Esoteric Theory below min_sample", () => {
    const score = scoreAnswer(DIST, 5, 29, 30);
    expect(score.provisional).toBe(true);
    expect(score.tier).toBe(ESOTERIC_THEORY);
  });

  it("gives a fair start through priors", () => {
    const dist = new Map([
      [1, 20],
      [2, 10],
      [3, 1],
    ]);
    expect(scoreAnswer(dist, 3, 1, 30).tier).toBe(ESOTERIC_THEORY);
  });

  it("handles an empty distribution", () => {
    expect(scoreAnswer(new Map(), 1, 0, 30).tier).toBe(STOCK_ARGUMENT);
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
    const keys = ["rare_rebuttal", "esoteric_theory", null, "silver_bullet", "fine_point", "stock_argument", "rare_rebuttal"];
    expect(shareText("Debatillion #42", keys, 345, 5)).toBe("Debatillion #42 🟦🟪⬛🟨🟩⬜🟦 345 pts 🔥5");
  });

  it("has no flame without a streak", () => {
    expect(shareText("Debatillion #7 (archive)", [null, null], 0)).toBe("Debatillion #7 (archive) ⬛⬛ 0 pts");
    expect(shareText("Debatillion #1", ["stock_argument"], 10, 0)).not.toContain("🔥");
  });

  it("squares", () => {
    expect(squares(Array(7).fill("stock_argument"))).toBe("⬜".repeat(7));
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
