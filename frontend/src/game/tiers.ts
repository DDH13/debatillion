export interface TierInfo {
  key: string;
  label: string;
  points: number;
  square: string;
  color: string;
}

/** Same order, points and squares as debatillion/services/scoring.py. Colours match the squares. */
export const TIERS: TierInfo[] = [
  { key: "common_ground", label: "Common Ground", points: 10, square: "⬜", color: "#c9d1e0" },
  { key: "fair_point", label: "Fair Point", points: 15, square: "🟩", color: "#4fd17a" },
  { key: "strong_case", label: "Strong Case", points: 30, square: "🟦", color: "#4d8dff" },
  { key: "rare_rebuttal", label: "Rare Rebuttal", points: 60, square: "🟨", color: "#ffd166" },
  { key: "deep_cut", label: "Deep Cut", points: 85, square: "🟥", color: "#ff5252" },
  { key: "best_speaker", label: "Best Speaker", points: 100, square: "🟪", color: "#b07bff" },
];

export const MISS: TierInfo = { key: "miss", label: "No case made", points: 0, square: "⬛", color: "#3d4f6e" };

const BY_KEY = new Map(TIERS.map((t) => [t.key, t]));

export function tierInfo(key: string | null | undefined): TierInfo {
  return (key && BY_KEY.get(key)) || MISS;
}

export const POINTS_PER_PROMPT_MAX = 100;

export function maxPoints(promptCount: number): number {
  return promptCount * POINTS_PER_PROMPT_MAX;
}
