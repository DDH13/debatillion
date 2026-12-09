export interface TierInfo {
  key: string;
  label: string;
  points: number;
  square: string;
  color: string;
  /** A line from the house, shown on the stamp and in the legend. */
  quip: string;
}

/** Same order, points and squares as backend/src/services/scoring.ts. Colours match the squares. */
export const TIERS: TierInfo[] = [
  { key: "stock_argument", label: "Stock Argument", points: 10, square: "⬜", color: "#c9d1e0", quip: "Heard it before. The house nods politely." },
  { key: "fine_point", label: "Fine Point", points: 30, square: "🟩", color: "#4fd17a", quip: "A tidy point, well made." },
  { key: "rare_rebuttal", label: "Rare Rebuttal", points: 60, square: "🟦", color: "#4d8dff", quip: "Few saw that coming." },
  { key: "esoteric_theory", label: "Esoteric Theory", points: 85, square: "🟪", color: "#b07bff", quip: "Someone's read the footnotes." },
  { key: "silver_bullet", label: "Silver Bullet", points: 100, square: "🟨", color: "#ffd166", quip: "One shot. The house falls silent." },
];

export const MISS: TierInfo = { key: "miss", label: "No case made", points: 0, square: "⬛", color: "#3d4f6e", quip: "The floor was yielded." };

const BY_KEY = new Map(TIERS.map((t) => [t.key, t]));

export function tierInfo(key: string | null | undefined): TierInfo {
  return (key && BY_KEY.get(key)) || MISS;
}

export const POINTS_PER_PROMPT_MAX = 100;

export function maxPoints(promptCount: number): number {
  return promptCount * POINTS_PER_PROMPT_MAX;
}
