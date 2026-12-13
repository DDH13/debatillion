/**
 * Fill a prompt's answers from one tab of a Google Sheet.
 *
 * The tab has the layout of the curated sheet (see scripts/wrapped-sheet-to-yaml.py):
 *
 *     row 1:  the question (shown in the preview, not imported)
 *     A:      the answer's display text
 *     B:      points: 10/30/60/85/100; 15 scores 10; blank scores 85
 *     C:      aliases, comma-separated (optional)
 *     D:      trivia shown after the round (optional)
 *
 * The sheet must be shared as "Anyone with the link can view". It is read through
 * Google's CSV export of that tab (the `gid` in the link), fetched by the Worker.
 *
 * A row matches an existing answer by display text or by any alias, so re-importing
 * updates instead of duplicating. Points and trivia are set from the sheet (a blank
 * trivia cell leaves existing trivia alone), aliases are only ever added, and nothing
 * is deleted. Writing goes through importContent, like the seed, so short-name aliases
 * are derived the same way.
 */
import { jsonList, one, q, rows, type PromptStatus } from "../db";
import { CsvError, readCsv } from "./csv";
import { GameError, notFound, pyRepr } from "./errors";
import { importContent } from "./importer";
import { normalize } from "./normalize";

export type Fetcher = (url: string) => Promise<Response>;

const BLANK_POINTS = 85;
/** Sheet points → game points. 15 ("just below the 10s") is not a tier and scores 10. */
const SHEET_POINTS: Record<number, number> = { 10: 10, 15: 10, 30: 30, 60: 60, 85: 85, 100: 100 };

export interface SheetLineError {
  line: number;
  message: string;
}

export class SheetImportError extends GameError {
  constructor(message: string, errors: SheetLineError[] = []) {
    super(422, "invalid_sheet", message, { errors });
  }
}

// --------------------------------------------------------------------------- link

/**
 * The CSV export URL of the tab a Google Sheets link points at. Only the spreadsheet id
 * and tab id are taken from the link, so nothing else can be fetched through it.
 */
export function sheetCsvUrl(link: string): string {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new SheetImportError("That isn't a link. Paste the Google Sheet's address from the browser.");
  }
  const id = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})(?:\/|$)/.exec(url.pathname)?.[1];
  if (url.hostname !== "docs.google.com" || !id) {
    throw new SheetImportError("That isn't a Google Sheets link (https://docs.google.com/spreadsheets/d/…).");
  }
  if (id === "e") throw new SheetImportError("Use the sheet's normal link, not a “Publish to web” link.");
  // The tab: ?gid=… or #gid=… (the browser's address bar has both); the first tab otherwise.
  const gid = url.searchParams.get("gid") ?? /(?:^|[#&])gid=(\d+)/.exec(url.hash)?.[1] ?? "0";
  if (!/^\d+$/.test(gid)) throw new SheetImportError("The link's tab id (gid) isn't a number.");
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
}

export async function fetchSheetCsv(fetcher: Fetcher, link: string): Promise<string> {
  const url = sheetCsvUrl(link);
  let res: Response;
  try {
    res = await fetcher(url);
  } catch {
    throw new SheetImportError("Couldn't reach Google Sheets. Try again.");
  }
  const type = res.headers.get("content-type") ?? "";
  if (res.ok && type.includes("text/csv")) return await res.text();
  // A private sheet answers with a sign-in page (HTML) or 401/403; a bad id or tab with 400/404.
  if (res.status === 400 || res.status === 404) {
    throw new SheetImportError("Google couldn't find that sheet or tab. Check the link, including the tab (gid).");
  }
  throw new SheetImportError(
    "Google wouldn't share that sheet. In the sheet, choose Share → General access → “Anyone with the link” (Viewer).",
  );
}

// --------------------------------------------------------------------------- parse

export interface SheetRow {
  line: number;
  text: string;
  points: number;
  aliases: string[];
  trivia: string | null;
}

export interface ParsedSheet {
  /** Cell A1: the tab's question, for checking it's the right tab. */
  question: string;
  rows: SheetRow[];
  warnings: string[];
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export function parseSheetCsv(text: string): ParsedSheet {
  const out: SheetRow[] = [];
  const errors: SheetLineError[] = [];
  const warnings: string[] = [];
  const seen = new Map<string, SheetRow>(); // normalised display text -> row
  const named = new Map<string, SheetRow>(); // normalised display text or alias -> row
  let question = "";
  let first = true;
  try {
    for (const { cells, lineNum: line } of readCsv(text.replace(/^﻿/, ""))) {
      if (first) {
        first = false;
        question = clean(cells[0] ?? "");
        continue;
      }
      const name = clean(cells[0] ?? "");
      if (!name) continue;
      const rawPoints = clean(cells[1] ?? "");
      const num = rawPoints === "" ? BLANK_POINTS : Number(rawPoints);
      const points = SHEET_POINTS[num];
      if (points === undefined) {
        errors.push({ line, message: `points must be 10, 15, 30, 60, 85, 100 or blank, got ${pyRepr(rawPoints)}` });
        continue;
      }
      if (!normalize(name)) {
        errors.push({ line, message: `${pyRepr(name)} has no letters or digits` });
        continue;
      }
      const aliases = (cells[2] ?? "").split(",").map(clean).filter(Boolean);
      const trivia = clean(cells[3] ?? "") || null;
      const norm = normalize(name);
      const earlier = named.get(norm);
      if (earlier) {
        // The same answer again (by text or an earlier alias): keep the first, merge its aliases.
        warnings.push(`line ${line}: ${pyRepr(name)} repeats line ${earlier.line}; its aliases were merged into it`);
        earlier.aliases.push(...aliases);
        earlier.trivia ??= trivia;
        for (const a of aliases) if (!named.has(normalize(a))) named.set(normalize(a), earlier);
        continue;
      }
      const row = { line, text: name, points, aliases, trivia };
      seen.set(norm, row);
      named.set(norm, row);
      for (const a of aliases) if (!named.has(normalize(a))) named.set(normalize(a), row);
      out.push(row);
    }
  } catch (err) {
    if (!(err instanceof CsvError)) throw err;
    errors.push({ line: 0, message: `the sheet's CSV is malformed: ${err.message}` });
  }
  if (errors.length) throw new SheetImportError("Nothing was imported. Fix these rows and try again.", errors);
  if (out.length === 0) throw new SheetImportError("That tab has no answers below row 1.");

  // An alias may belong to one answer only: drop any that names another answer or is claimed twice.
  const claims = new Map<string, Set<string>>();
  for (const r of out) for (const a of r.aliases) claims.set(normalize(a), (claims.get(normalize(a)) ?? new Set()).add(r.text));
  for (const r of out) {
    const own = new Set([normalize(r.text)]);
    r.aliases = r.aliases.filter((a) => {
      const n = normalize(a);
      if (!n || own.has(n)) return false;
      if (seen.has(n) || claims.get(n)!.size > 1) {
        warnings.push(`line ${r.line}: dropped alias ${pyRepr(a)} of ${pyRepr(r.text)}: it matches another answer`);
        return false;
      }
      own.add(n);
      return true;
    });
  }
  return { question, rows: out, warnings };
}

// --------------------------------------------------------------------------- plan and apply

interface PromptFields {
  id: number;
  text: string;
  rules_note: string | null;
  status: PromptStatus;
  min_sample: number;
  short_names: number;
}

export interface SheetPlanRow {
  line: number;
  /** The text in the sheet. */
  answer: string;
  /** The stored answer it updates, when matched through an alias or a different spelling. */
  existing: string | null;
  points: number;
  aliases: string[];
  trivia: string | null;
  action: "create" | "update" | "unchanged";
}

export interface SheetPreview {
  question: string;
  created: number;
  updated: number;
  unchanged: number;
  /** The prompt derives short-name aliases from all its answers: import its rows in one request. */
  short_names: boolean;
  rows: SheetPlanRow[];
  warnings: string[];
}

async function getPrompt(db: D1Database, promptId: number): Promise<PromptFields> {
  const prompt = await one<PromptFields>(db, "SELECT * FROM prompts WHERE id = ?", promptId);
  if (!prompt) throw notFound("Prompt");
  return prompt;
}

/** What importing the sheet would do to the prompt, without writing anything. */
export async function previewSheet(db: D1Database, promptId: number, parsed: ParsedSheet): Promise<SheetPreview> {
  const prompt = await getPrompt(db, promptId);
  const [answerRes, aliasRes] = await db.batch([
    q(db, "SELECT id, display_text, points, trivia FROM answers WHERE prompt_id = ?", promptId),
    q(db, "SELECT answer_id, alias_norm FROM answer_aliases WHERE prompt_id = ?", promptId),
  ]);
  type Known = { id: number; display_text: string; points: number | null; trivia: string | null; aliases: Set<string> };
  const answers = new Map<number, Known>(
    rows<Omit<Known, "aliases">>([answerRes], 0).map((a) => [a.id, { ...a, aliases: new Set<string>() }]),
  );
  const byAlias = new Map<string, Known>();
  for (const r of rows<{ answer_id: number; alias_norm: string }>([aliasRes], 0)) {
    const a = answers.get(r.answer_id);
    if (!a) continue;
    a.aliases.add(r.alias_norm);
    byAlias.set(r.alias_norm, a);
  }
  const byDisplay = new Map([...answers.values()].map((a) => [a.display_text, a]));

  const preview: SheetPreview = {
    question: parsed.question,
    created: 0,
    updated: 0,
    unchanged: 0,
    short_names: Boolean(prompt.short_names),
    rows: [],
    warnings: [...parsed.warnings],
  };
  const taken = new Map<number, number>(); // existing answer id -> first sheet line that matched it
  for (const row of parsed.rows) {
    const known = byDisplay.get(row.text) ?? byAlias.get(normalize(row.text));
    if (known && taken.has(known.id)) {
      preview.warnings.push(
        `line ${row.line}: ${pyRepr(row.text)} is the same answer as line ${taken.get(known.id)} (${pyRepr(known.display_text)}); skipped`,
      );
      continue;
    }
    let action: SheetPlanRow["action"] = "create";
    if (known) {
      taken.set(known.id, row.line);
      const sameAliases = row.aliases.every((a) => known.aliases.has(normalize(a)));
      const sameTrivia = row.trivia === null || row.trivia === known.trivia;
      action = known.points === row.points && sameAliases && sameTrivia ? "unchanged" : "update";
    }
    preview[action === "create" ? "created" : action === "update" ? "updated" : "unchanged"] += 1;
    preview.rows.push({
      line: row.line,
      answer: row.text,
      existing: known && known.display_text !== row.text ? known.display_text : null,
      points: row.points,
      aliases: row.aliases,
      trivia: row.trivia,
      action,
    });
  }
  return preview;
}

export interface SheetApplyRow {
  /** The answer's display text: the stored one for an update. */
  text: string;
  points: number;
  aliases: string[];
  trivia: string | null;
}

export interface SheetApplyResult {
  answers_created: number;
  aliases_created: number;
  warnings: string[];
}

/** Write the rows of a preview (or a part of them) to the prompt. */
export async function applySheetRows(db: D1Database, promptId: number, applyRows: SheetApplyRow[]): Promise<SheetApplyResult> {
  const prompt = await getPrompt(db, promptId);
  // The importer upserts is_gem from the document: keep each existing answer's gem.
  const gems = new Set(
    rows<{ display_text: string }>(
      [
        await q(
          db,
          `SELECT display_text FROM answers
            WHERE prompt_id = ? AND is_gem = 1 AND display_text IN (SELECT value FROM json_each(?))`,
          promptId,
          jsonList(applyRows.map((r) => r.text)),
        ).all(),
      ],
      0,
    ).map((r) => r.display_text),
  );
  const report = await importContent(db, {
    prompts: [
      {
        text: prompt.text,
        rules: prompt.rules_note,
        status: prompt.status,
        min_sample: prompt.min_sample,
        short_names: Boolean(prompt.short_names),
        answers: applyRows.map((r) => ({
          text: r.text,
          points: r.points,
          aliases: r.aliases,
          gem: gems.has(r.text),
          ...(r.trivia ? { trivia: r.trivia } : {}),
        })),
      },
    ],
  });
  return { answers_created: report.answers_created, aliases_created: report.aliases_created, warnings: report.warnings };
}
