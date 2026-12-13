// Filling a prompt's answers from a Google Sheet tab (services/sheetImport.ts).
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { parseSheetCsv, sheetCsvUrl } from "../../src/services/sheetImport";
import { ADMIN, loadContent, useClient } from "../helpers";

const ID = "1ow8kGB45lQkQW4jLDEJbzvkFYJK2lIFF7H4JyCwPABI";
const LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit?gid=42#gid=42`;
const EXPORT = `https://docs.google.com/spreadsheets/d/${ID}/export?format=csv&gid=42`;
const csv = (text: string) => () => new Response(text, { headers: { "content-type": "text/csv; charset=utf-8" } });

describe("sheet links", () => {
  it.each([
    [LINK, EXPORT],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=42`, EXPORT],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit`, EXPORT.replace("gid=42", "gid=0")],
    [`  https://docs.google.com/spreadsheets/d/${ID}  `, EXPORT.replace("gid=42", "gid=0")],
  ])("reads %s", (link, url) => {
    expect(sheetCsvUrl(link)).toBe(url);
  });

  it.each([
    ["not a link", /isn't a link/],
    ["https://example.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz", /isn't a Google Sheets link/],
    ["https://docs.google.com/document/d/abcdefghijklmnopqrstuvwxyz/edit", /isn't a Google Sheets link/],
  ])("rejects %s", (link, message) => {
    expect(() => sheetCsvUrl(link)).toThrow(message);
  });
});

describe("sheet rows", () => {
  it("maps points, merges repeats and drops aliases that clash", () => {
    const parsed = parseSheetCsv(
      [
        "Name a logical fallacy,,,",
        "Straw man,10,strawman,",
        "Red herring,15,,A fishy distraction",
        "Slippery slope,,,",
        "Strawman,30,straw-man argument,",
        "Ad hominem,100,red herring,",
        ",,,",
      ].join("\r\n"),
    );
    expect(parsed.question).toBe("Name a logical fallacy");
    expect(parsed.rows.map((r) => [r.line, r.text, r.points, r.aliases, r.trivia])).toEqual([
      [2, "Straw man", 10, ["strawman", "straw-man argument"], null], // "Strawman" is its alias
      [3, "Red herring", 10, [], "A fishy distraction"],
      [4, "Slippery slope", 85, [], null],
      [6, "Ad hominem", 100, [], null],
    ]);
    expect(parsed.warnings).toEqual([
      "line 5: 'Strawman' repeats line 2; its aliases were merged into it",
      "line 6: dropped alias 'red herring' of 'Ad hominem': it matches another answer",
    ]);
  });

  it("lists every bad row", () => {
    expect(() => parseSheetCsv("Q\nStraw man,12\nAd hominem,lots\nRed herring,85")).toThrow(
      expect.objectContaining({
        code: "invalid_sheet",
        extra: {
          errors: [
            { line: 2, message: "points must be 10, 15, 30, 60, 85, 100 or blank, got '12'" },
            { line: 3, message: "points must be 10, 15, 30, 60, 85, 100 or blank, got 'lots'" },
          ],
        },
      }),
    );
  });
});

describe("sheet import", () => {
  const c = useClient();

  async function prompt() {
    await loadContent({
      prompts: [
        {
          text: "Name a logical fallacy",
          answers: [
            { text: "Straw man", aliases: ["strawman"], points: 30 },
            { text: "Ad hominem", gem: true },
          ],
        },
      ],
    });
    return (await env.DB.prepare("SELECT id FROM prompts").first<number>("id"))!;
  }

  it("previews, then applies the rows", async () => {
    const client = c.current;
    const pid = await prompt();
    client.sheets.set(
      EXPORT,
      csv("Name a logical fallacy\nStrawman,30\nAd hominem,85,,Attacks the person\nRed herring,15,red-herring fallacy\n"),
    );

    const preview = await client.post(`/admin/prompts/${pid}/answers/sheet/preview`, { json: { url: LINK }, headers: ADMIN });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ question: "Name a logical fallacy", created: 1, updated: 1, unchanged: 1, short_names: false });
    expect(preview.body.rows.map((r: any) => [r.answer, r.existing, r.points, r.action])).toEqual([
      ["Strawman", "Straw man", 30, "unchanged"],
      ["Ad hominem", null, 85, "update"],
      ["Red herring", null, 10, "create"],
    ]);
    // Nothing is written by a preview.
    expect(await env.DB.prepare("SELECT count(*) AS n FROM answers").first<number>("n")).toBe(2);

    const rows = preview.body.rows.map((r: any) => ({ text: r.existing ?? r.answer, points: r.points, aliases: r.aliases, trivia: r.trivia }));
    const applied = await client.post(`/admin/prompts/${pid}/answers/sheet/apply`, { json: { rows }, headers: ADMIN });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ answers_created: 1, warnings: [] });

    const answers = (
      await env.DB.prepare("SELECT display_text, points, is_gem, trivia FROM answers ORDER BY id").all()
    ).results;
    expect(answers).toEqual([
      { display_text: "Straw man", points: 30, is_gem: 0, trivia: null },
      { display_text: "Ad hominem", points: 85, is_gem: 1, trivia: "Attacks the person" }, // the gem is kept
      { display_text: "Red herring", points: 10, is_gem: 0, trivia: null },
    ]);
    const again = await client.post(`/admin/prompts/${pid}/answers/sheet/preview`, { json: { url: LINK }, headers: ADMIN });
    expect([again.body.created, again.body.updated, again.body.unchanged]).toEqual([0, 0, 3]);
  });

  it("explains a sheet that isn't shared, or doesn't exist", async () => {
    const client = c.current;
    const pid = await prompt();
    const post = () => client.post(`/admin/prompts/${pid}/answers/sheet/preview`, { json: { url: LINK }, headers: ADMIN });

    client.sheets.set(EXPORT, () => new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }));
    let r = await post();
    expect([r.status, r.body.error]).toEqual([422, "invalid_sheet"]);
    expect(r.body.detail).toMatch(/Anyone with the link/);

    client.sheets.set(EXPORT, () => new Response("", { status: 404 }));
    r = await post();
    expect(r.body.detail).toMatch(/couldn't find that sheet or tab/);

    r = await client.post(`/admin/prompts/${pid}/answers/sheet/preview`, { json: { url: "https://example.com" }, headers: ADMIN });
    expect([r.status, r.body.detail]).toEqual([422, expect.stringMatching(/isn't a Google Sheets link/)]);
  });

  it("rejects rows whose points aren't a tier", async () => {
    const client = c.current;
    const pid = await prompt();
    const r = await client.post(`/admin/prompts/${pid}/answers/sheet/apply`, {
      json: { rows: [{ text: "Red herring", points: 15, aliases: [], trivia: null }] },
      headers: ADMIN,
    });
    expect(r.status).toBe(422);
  });
});
