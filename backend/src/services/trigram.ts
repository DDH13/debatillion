/**
 * Trigram similarity with the same results as Postgres pg_trgm's `similarity()`,
 * which the fuzzy matcher used before the move to D1:
 *
 * - each word is padded as "  word " and cut into 3-character trigrams;
 * - the trigrams of all words form a set;
 * - similarity = shared / (|A| + |B| - shared), computed in single precision.
 */

const WORD_SPLIT = /[^\p{L}\p{N}]+/u;

export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(WORD_SPLIT)) {
    if (!word) continue;
    const chars = Array.from(`  ${word} `);
    for (let i = 0; i + 3 <= chars.length; i++) out.add(chars[i] + chars[i + 1] + chars[i + 2]);
  }
  return out;
}

export function similarity(a: string | Set<string>, b: string | Set<string>): number {
  const ta = typeof a === "string" ? trigrams(a) : a;
  const tb = typeof b === "string" ? trigrams(b) : b;
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return Math.fround(shared / (ta.size + tb.size - shared));
}
