// Parity with the original Python + Postgres implementation. test/golden.json was
// generated from that stack (Python normalize(), Postgres pg_trgm similarity(), and
// match_answer() over seed/prompts.yaml) before it was removed.
import { describe, expect, it } from "vitest";
import golden from "../golden.json";
import { normalize } from "../../src/services/normalize";
import { similarity } from "../../src/services/trigram";

describe("normalize() matches the Python implementation", () => {
  it(`agrees on ${golden.normalize.length} inputs`, () => {
    const mismatches = golden.normalize
      .filter(([input, expected]) => normalize(input) !== expected)
      .map(([input, expected]) => ({ input, expected, got: normalize(input) }));
    expect(mismatches).toEqual([]);
  });
});

describe("similarity() matches pg_trgm", () => {
  it(`agrees on ${golden.similarity.length} pairs`, () => {
    const mismatches = (golden.similarity as [string, string, number][])
      .filter(([a, b, expected]) => similarity(a, b) !== expected)
      .map(([a, b, expected]) => ({ a, b, expected, got: similarity(a, b) }));
    expect(mismatches).toEqual([]);
  });
});
