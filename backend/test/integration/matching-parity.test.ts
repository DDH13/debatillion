// Answer matching over the real seed content gives the same result as the original
// Postgres pg_trgm matcher for every input recorded in test/golden.json.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import golden from "../golden.json";
import { importContent, parseContent } from "../../src/services/importer";
import { matchAnswer } from "../../src/services/matching";
import { resetDb } from "../helpers";
import seed from "../../seed/prompts.yaml?raw";

const KINDS: Record<string, string> = { e: "exact", s: "suggestion", r: "rejected" };

describe("matching parity with pg_trgm", () => {
  it("agrees on every recorded input", async () => {
    await resetDb();
    await importContent(env.DB, parseContent(seed));
    const prompts = new Map(
      (await env.DB.prepare("SELECT id, text FROM prompts").all<{ id: number; text: string }>()).results.map((p) => [
        p.text,
        p.id,
      ]),
    );
    const cases = golden.match as unknown as Record<string, [string, string, string | null][]>;
    const mismatches = [];
    let checked = 0;
    for (const [prompt, inputs] of Object.entries(cases)) {
      const id = prompts.get(prompt);
      expect(id, prompt).toBeDefined();
      for (const [input, kind, answer] of inputs) {
        const got = await matchAnswer(env.DB, id!, input, 0.55);
        checked++;
        if (got.kind !== KINDS[kind] || (got.displayText ?? null) !== answer) {
          mismatches.push({ prompt, input, expected: [KINDS[kind], answer], got: [got.kind, got.displayText ?? null] });
        }
      }
    }
    expect(checked).toBeGreaterThan(6000);
    expect(mismatches).toEqual([]);
  });
});
