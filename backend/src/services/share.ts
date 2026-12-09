import { MISS_SQUARE, TIERS_BY_KEY } from "./scoring";

/** One square per prompt: a tier colour, or the miss square for a pass or timeout. */
export function squares(tierKeys: readonly (string | null)[]): string {
  return tierKeys.map((k) => (k ? TIERS_BY_KEY[k].square : MISS_SQUARE)).join("");
}

/** e.g. "Debatillion #42 🟨🟦⬛🟥🟪🟩⬜ 385 pts 🔥5". Never includes answers. */
export function shareText(
  title: string,
  tierKeys: readonly (string | null)[],
  points: number,
  streak: number | null = null,
): string {
  let text = `${title} ${squares(tierKeys)} ${points} pts`;
  if (streak) text += ` 🔥${streak}`;
  return text;
}
