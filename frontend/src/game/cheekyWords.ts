/**
 * Words players type to fish for the autocorrect's "Did you mean X?" instead of answering.
 * They are told off in the UI and never sent to the server. Extend the list as needed.
 */
export const BLOCKED_WORDS: readonly string[] = ["ronos", "sonos", "bonos"];

/** Mirrors the backend's normalisation: NFKD and strip accents, lowercase, drop punctuation,
 *  strip a leading the/a/an, collapse whitespace. */
export function normalizeGuess(text: string): string {
  const plain = text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.replace(/^(the|a|an)\s+/, "");
}

export function isBlocked(text: string): boolean {
  return BLOCKED_WORDS.includes(normalizeGuess(text));
}
