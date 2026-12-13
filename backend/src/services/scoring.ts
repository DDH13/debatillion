/**
 * Scoring.
 *
 * An answer with fixed `points` (set from the curated sheet) always scores those points and
 * their tier. Any other answer is scored by rarity:
 *
 *   effective(a)  = prior_count + count
 *   percentile(a) = Σ effective of answers more popular than a / Σ effective of all answers
 */

export interface Tier {
  key: string;
  label: string;
  points: number;
  /** The percentile must be below this (1.01 for the top tier). */
  upper: number;
  square: string;
}

export const STOCK_ARGUMENT: Tier = { key: "stock_argument", label: "Stock Argument", points: 10, upper: 0.4, square: "⬜" };
export const FINE_POINT: Tier = { key: "fine_point", label: "Fine Point", points: 30, upper: 0.7, square: "🟩" };
export const RARE_REBUTTAL: Tier = { key: "rare_rebuttal", label: "Rare Rebuttal", points: 60, upper: 0.9, square: "🟦" };
export const ESOTERIC_THEORY: Tier = { key: "esoteric_theory", label: "Esoteric Theory", points: 85, upper: 0.98, square: "🟪" };
export const SILVER_BULLET: Tier = { key: "silver_bullet", label: "Silver Bullet", points: 100, upper: 1.01, square: "🟨" };

export const TIERS: readonly Tier[] = [STOCK_ARGUMENT, FINE_POINT, RARE_REBUTTAL, ESOTERIC_THEORY, SILVER_BULLET];
export const TIERS_BY_KEY: Record<string, Tier> = Object.fromEntries(TIERS.map((t) => [t.key, t]));
export const MISS_SQUARE = "⬛";

export interface Score {
  /** null for an answer with fixed points. */
  percentile: number | null;
  tier: Tier;
  provisional: boolean;
  points: number;
}

export function tierFor(percentile: number): Tier {
  return TIERS.find((t) => percentile < t.upper) ?? SILVER_BULLET;
}

export const TIER_POINTS: readonly number[] = TIERS.map((t) => t.points);

/** The score of an answer with fixed points: always that tier, never provisional. */
export function fixedScore(points: number): Score {
  const tier = TIERS.find((t) => t.points === points);
  if (!tier) throw new Error(`fixed points must be one of ${TIER_POINTS.join(", ")}, got ${points}`);
  return { percentile: null, tier, provisional: false, points };
}

/**
 * Score one answer against a distribution of effective counts.
 *
 * `total` is the number of real accepted answers to the prompt. Below `minSample`
 * the score is provisional and can't reach Silver Bullet.
 */
export function scoreAnswer(
  distribution: ReadonlyMap<number, number>,
  answerId: number,
  total: number,
  minSample: number,
): Score {
  const mine = distribution.get(answerId) ?? 0;
  let denom = 0;
  let morePopular = 0;
  for (const v of distribution.values()) {
    denom += v;
    if (v > mine) morePopular += v;
  }
  const percentile = denom > 0 ? morePopular / denom : 0;
  let tier = tierFor(percentile);
  const provisional = total < minSample;
  if (provisional && tier === SILVER_BULLET) tier = ESOTERIC_THEORY;
  return { percentile, tier, provisional, points: tier.points };
}
