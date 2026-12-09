// Prompts flagged `short_names` match a school or a person by its distinctive word:
// "Wycherly" for "Wycherly International School", "Chanidu" for "Chanidu Ratnayake".
import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { importContent } from "../../src/services/importer";
import { matchAnswer } from "../../src/services/matching";
import { resetDb } from "../helpers";

const SCHOOLS = [
  "Wycherly International School",
  "Trinity College Kandy",
  "Dharmaraja College Kandy",
  "Kandy Girls High School",
];
const PEOPLE = [
  "Chanidu Ratnayake",
  "Rahul de Silva",
  "Sandaruwani de Silva",
  { text: "Shalem", aliases: ["Shalem Sumanthiran"] },
];

const content = (shortNames: boolean) => ({
  prompts: [
    { text: "Name a school", short_names: shortNames, answers: SCHOOLS },
    { text: "Name a debater", short_names: shortNames, answers: PEOPLE },
  ],
});

async function matcher() {
  const rows = (await env.DB.prepare("SELECT id, text FROM prompts").all<{ id: number; text: string }>()).results;
  const ids = new Map(rows.map((r) => [r.text, r.id]));
  return async (prompt: string, input: string) => {
    const got = await matchAnswer(env.DB, ids.get(prompt)!, input, 0.55);
    return [got.kind, got.displayText ?? null];
  };
}

describe("short-name matching", () => {
  beforeEach(resetDb);

  it("matches schools by their distinctive word", async () => {
    await importContent(env.DB, content(true));
    const match = await matcher();
    expect(await match("Name a school", "Wycherly")).toEqual(["exact", "Wycherly International School"]);
    expect(await match("Name a school", "Whycherly")).toEqual(["suggestion", "Wycherly International School"]);
    expect(await match("Name a school", "Wycherly Intl")).toEqual(["suggestion", "Wycherly International School"]);
    expect(await match("Name a school", "Trinity")).toEqual(["exact", "Trinity College Kandy"]);
    expect(await match("Name a school", "Kandy")).toEqual(["rejected", null]);
    expect((await match("Name a school", "College"))[0]).not.toBe("exact");
    expect(await match("Name a school", "Kandy Girls High School")).toEqual(["exact", "Kandy Girls High School"]);
  });

  it("matches people by a correct first name", async () => {
    await importContent(env.DB, content(true));
    const match = await matcher();
    expect(await match("Name a debater", "Chanidu")).toEqual(["exact", "Chanidu Ratnayake"]);
    expect(await match("Name a debater", "Ratnayake")).toEqual(["exact", "Chanidu Ratnayake"]);
    expect(await match("Name a debater", "Chanidu Ratnaike")).toEqual(["suggestion", "Chanidu Ratnayake"]);
    expect(await match("Name a debater", "Chanidu Xyzzyq Plugh")).toEqual(["suggestion", "Chanidu Ratnayake"]);
    expect(await match("Name a debater", "Shalem Sumantiran")).toEqual(["suggestion", "Shalem"]);
    expect(await match("Name a debater", "Rahul")).toEqual(["exact", "Rahul de Silva"]);
    expect(await match("Name a debater", "Silva")).toEqual(["rejected", null]);
    expect(await match("Name a debater", "Chanidoo Xyzzyq")).toEqual(["rejected", null]);
    expect(await match("Name a debater", "Chanidu Sandaruwani Rahul")).toEqual(["rejected", null]);
  });

  it("is opt-in", async () => {
    await importContent(env.DB, content(false));
    const match = await matcher();
    expect(await match("Name a school", "Whycherly")).toEqual(["rejected", null]);
    expect(await match("Name a debater", "Chanidu")).toEqual(["rejected", null]);
    expect(await match("Name a debater", "Chanidu Xyzzyq Plugh")).toEqual(["rejected", null]);
  });

  it("re-imports idempotently, without warnings", async () => {
    const first = await importContent(env.DB, content(true));
    expect(first.warnings).toEqual([]);
    const again = await importContent(env.DB, content(true));
    expect(again.aliases_created).toBe(0);
    expect(again.warnings).toEqual([]);
  });

  it("turns on for a prompt imported earlier without it", async () => {
    await importContent(env.DB, content(false));
    await importContent(env.DB, content(true));
    const match = await matcher();
    expect(await match("Name a school", "Wycherly")).toEqual(["exact", "Wycherly International School"]);
  });
});
