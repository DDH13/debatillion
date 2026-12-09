/**
 * Text normalisation shared by alias import and answer matching.
 *
 * Changing it means every stored `alias_norm` must be re-imported, because the
 * stored values would no longer match player input. It is pinned to the original
 * Python implementation by test/golden.json.
 */

const LEADING_ARTICLES = new Set(["the", "a", "an"]);

/** Python's str.casefold() for the cases toLowerCase() doesn't cover. */
function casefold(text: string): string {
  return text.toLowerCase().replace(/ß/g, "ss").replace(/ς/g, "σ");
}

/**
 * Unaccent, casefold, strip punctuation and leading articles, collapse whitespace.
 *
 *   "The Gettysburg Address!" -> "gettysburg address"
 *   "Peña-Nieto"              -> "pena nieto"
 */
export function normalize(text: string): string {
  const stripped = text.normalize("NFKD").replace(/\p{Mn}/gu, "");
  const folded = casefold(stripped).replaceAll("&", " and ");
  let words = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  while (words.length > 1 && LEADING_ARTICLES.has(words[0])) words = words.slice(1);
  return words.join(" ");
}
