import { all } from "../db";
import { normalize } from "./normalize";
import { similarity, trigrams } from "./trigram";

export interface MatchResult {
  kind: "exact" | "suggestion" | "rejected";
  answerId?: number;
  displayText?: string;
}

const REJECTED: MatchResult = { kind: "rejected" };

export interface AliasRow {
  answer_id: number;
  alias_norm: string;
  display_text: string;
}

/**
 * (1) exact match on the normalised alias; (2) otherwise the most similar alias at or
 * above the threshold, as a suggestion the player must confirm; (3) otherwise rejected.
 */
export function matchAgainst(aliases: readonly AliasRow[], text: string, threshold: number): MatchResult {
  const norm = normalize(text);
  if (!norm) return REJECTED;
  const exact = aliases.find((a) => a.alias_norm === norm);
  if (exact) return { kind: "exact", answerId: exact.answer_id, displayText: exact.display_text };

  const mine = trigrams(norm);
  let best: AliasRow | null = null;
  let bestScore = -1;
  for (const alias of aliases) {
    const score = similarity(alias.alias_norm, mine);
    if (score < threshold) continue;
    if (score > bestScore || (score === bestScore && best !== null && alias.answer_id < best.answer_id)) {
      best = alias;
      bestScore = score;
    }
  }
  return best ? { kind: "suggestion", answerId: best.answer_id, displayText: best.display_text } : REJECTED;
}

export async function matchAnswer(
  db: D1Database,
  promptId: number,
  text: string,
  threshold: number,
): Promise<MatchResult> {
  if (!normalize(text)) return REJECTED;
  // A prompt has a few dozen aliases, so one indexed read and an in-memory comparison
  // replace pg_trgm's index.
  const aliases = await all<AliasRow>(
    db,
    `SELECT al.answer_id, al.alias_norm, a.display_text
       FROM answer_aliases al JOIN answers a ON a.id = al.answer_id
      WHERE al.prompt_id = ?`,
    promptId,
  );
  return matchAgainst(aliases, text, threshold);
}
