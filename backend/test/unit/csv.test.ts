import { describe, expect, it } from "vitest";
import { CsvImportError, parseAnswerCsv } from "../../src/services/adminContent";

const summary = (rows: ReturnType<typeof parseAnswerCsv>) => rows.map((r) => [r.line, r.text, r.score, r.trivia]);

function errorsOf(source: string | Uint8Array) {
  try {
    parseAnswerCsv(source);
  } catch (err) {
    if (err instanceof CsvImportError) return err;
    throw err;
  }
  throw new Error("expected a CsvImportError");
}

describe("parseAnswerCsv", () => {
  it("parses rows with optional trivia and a header", () => {
    expect(summary(parseAnswerCsv("answer,score,trivia\nStraw man,10,Easy to knock down\nAd hominem,8\n"))).toEqual([
      [2, "Straw man", 10, "Easy to knock down"],
      [3, "Ad hominem", 8, null],
    ]);
  });

  it("handles no header, a BOM, CRLF, quotes and blank lines", () => {
    const source = '﻿Straw man,10\r\n\r\n"Hasty generalisation, or not",3,"Says ""too much"", too fast"\r\n';
    expect(summary(parseAnswerCsv(new TextEncoder().encode(source)))).toEqual([
      [1, "Straw man", 10, null],
      [3, "Hasty generalisation, or not", 3, 'Says "too much", too fast'],
    ]);
  });

  it("counts physical lines through quoted newlines", () => {
    expect(summary(parseAnswerCsv('"Two\nlines",1\nNext,2\n'))).toEqual([
      [2, "Two\nlines", 1, null],
      [3, "Next", 2, null],
    ]);
  });

  it("treats a blank trivia cell as none", () => {
    expect(parseAnswerCsv("Red herring,5,  \n")[0].trivia).toBeNull();
  });

  it("collects every bad line", () => {
    const err = errorsOf("Straw man,ten\n,4\nRed herring,-1\nOne,1,two,three\nstraw  MAN,2\nStraw man,1\n");
    expect(err.errors.map((e) => [e.line, e.message.split(" ")[0]])).toEqual([
      [1, "score"],
      [2, "answer"],
      [3, "score"],
      [4, "expected"],
      [6, "'Straw"],
    ]);
    expect(err.errors[0].message).toBe("score must be a whole number ≥ 0, got 'ten'");
    expect(err.errors[4].message).toBe("'Straw man' duplicates line 5");
  });

  it("rejects an empty file and bad encoding", () => {
    expect(errorsOf("answer,score\n\n").message).toMatch(/no answers/);
    expect(errorsOf(new Uint8Array([0xff, 0xfe, 0x00, 0x62])).message).toMatch(/UTF-8/);
  });
});
