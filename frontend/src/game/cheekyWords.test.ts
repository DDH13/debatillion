import { describe, it, expect } from "vitest";
import { isBlocked, normalizeGuess } from "./cheekyWords";

describe("cheekyWords", () => {
  it.each(["ronos", "Sonos", "BONOS"])("blocks %s whatever its case", (w) => {
    expect(isBlocked(w)).toBe(true);
  });

  it("ignores punctuation and surrounding whitespace", () => {
    expect(isBlocked("RONOS!")).toBe(true);
    expect(isBlocked("  ronos  ")).toBe(true);
    expect(isBlocked("s.o.n.o.s")).toBe(true);
  });

  it("ignores accents", () => {
    expect(isBlocked("Rónos")).toBe(true);
    expect(isBlocked("Bõnos")).toBe(true);
  });

  it("drops a leading article", () => {
    expect(isBlocked("the sonos")).toBe(true);
    expect(isBlocked("An Ronos")).toBe(true);
  });

  it("collapses inner whitespace when normalising", () => {
    expect(normalizeGuess("  The   Straw\t man ")).toBe("straw man");
  });

  it("only blocks exact matches", () => {
    expect(isBlocked("Straw man")).toBe(false);
    expect(isBlocked("sonos speaker")).toBe(false);
    expect(isBlocked("ronosx")).toBe(false);
    expect(isBlocked("")).toBe(false);
  });
});
