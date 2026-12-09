/**
 * Rarity scoring.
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

export const COMMON_GROUND: Tier = { key: "common_ground", label: "Common Ground", points: 10, upper: 0.4, square: "⬜" };
export const FAIR_POINT: Tier = { key: "fair_point", label: "Fair Point", points: 15, upper: 0.6, square: "🟩" };
export const STRONG_CASE: Tier = { key: "strong_case", label: "Strong Case", points: 30, upper: 0.8, square: "🟦" };
export const RARE_REBUTTAL: Tier = { key: "rare_rebuttal", label: "Rare Rebuttal", points: 60, upper: 0.92, square: "🟨" };
export const DEEP_CUT: Tier = { key: "deep_cut", label: "Deep Cut", points: 85, upper: 0.98, square: "🟥" };
export const BEST_SPEAKER: Tier = { key: "best_speaker", label: "Best Speaker", points: 100, upper: 1.01, square: "🟪" };

export const TIERS: readonly Tier[] = [COMMON_GROUND, FAIR_POINT, STRONG_CASE, RARE_REBUTTAL, DEEP_CUT, BEST_SPEAKER];
export const TIERS_BY_KEY: Record<string, Tier> = Object.fromEntries(TIERS.map((t) => [t.key, t]));
export const MISS_SQUARE = "⬛";

export interface Score {
  percentile: number;
  tier: Tier;
  provisional: boolean;
  points: number;
}

export function tierFor(percentile: number): Tier {
  return TIERS.find((t) => percentile < t.upper) ?? BEST_SPEAKER;
}

/**
 * Score one answer against a distribution of effective counts.
 *
 * `total` is the number of real accepted answers to the prompt. Below `minSample`
 * the score is provisional and can't reach Best Speaker.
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
  if (provisional && tier === BEST_SPEAKER) tier = DEEP_CUT;
  return { percentile, tier, provisional, points: tier.points };
}
