/**
 * Admin console: CRUD for prompts and answers, plus CSV import of answers.
 *
 * CSV format, one answer per line (header row optional):
 *
 *     answer,score,trivia
 *     Straw man,10,Misrepresenting an argument to make it easier to attack
 *     Ad hominem,8
 *
 * `score` becomes the answer's `prior_count`. Answers are matched by display
 * text, or by any of their aliases, so re-importing updates instead of
 * duplicating. A blank trivia cell leaves existing trivia alone. Nothing is
 * ever deleted by an import.
 */
import { all, bool, jsonList, one, q, rows, type PromptStatus } from "../db";
import { CsvError, readCsv } from "./csv";
import { GameError, notFound, pyRepr } from "./errors";
import { normalize } from "./normalize";
import { tierFor } from "./scoring";

// --------------------------------------------------------------------------- read

const PROMPT_PLAYED = (col: string) =>
  `(EXISTS (SELECT 1 FROM play_answers pa WHERE pa.prompt_id = ${col})
    OR EXISTS (SELECT 1 FROM round_prompts rp WHERE rp.prompt_id = ${col}))`;

/** What players did with a prompt. */
export interface PromptStats {
  /** Accepted answers. */
  responses: number;
  passes: number;
  timeouts: number;
}

const PROMPT_STATS = (col: string) => `
  coalesce((SELECT total FROM prompt_stats ps WHERE ps.prompt_id = ${col}), 0) AS responses,
  (SELECT count(*) FROM play_answers pa WHERE pa.prompt_id = ${col} AND pa.outcome = 'passed') AS passes,
  (SELECT count(*) FROM play_answers pa WHERE pa.prompt_id = ${col} AND pa.outcome = 'timed_out') AS timeouts`;

export interface PromptSummary extends PromptStats {
  id: number;
  text: string;
  status: PromptStatus;
  answer_count: number;
  played: boolean;
}

export async function listPrompts(
  db: D1Database,
  filters: { status?: PromptStatus | null; q?: string | null },
): Promise<PromptSummary[]> {
  const where: string[] = [];
  const params: string[] = [];
  if (filters.status) {
    where.push("p.status = ?");
    params.push(filters.status);
  }
  if (filters.q && filters.q.trim()) {
    where.push("p.text LIKE ?");
    params.push(`%${filters.q.trim()}%`);
  }
  const found = await all<Omit<PromptSummary, "played"> & { played: number }>(
    db,
    `SELECT p.id, p.text, p.status,
            (SELECT count(*) FROM answers a WHERE a.prompt_id = p.id) AS answer_count,
            ${PROMPT_PLAYED("p.id")} AS played,
            ${PROMPT_STATS("p.id")}
       FROM prompts p
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY p.id`,
    ...params,
  );
  return found.map((r) => ({ ...r, played: bool(r.played) }));
}

interface PromptRow {
  id: number;
  text: string;
  rules_note: string | null;
  status: PromptStatus;
  min_sample: number;
}

interface AnswerRow {
  id: number;
  prompt_id: number;
  display_text: string;
  prior_count: number;
  points: number | null;
  is_gem: number;
  trivia: string | null;
}

async function getPrompt(db: D1Database, promptId: number): Promise<PromptRow> {
  const prompt = await one<PromptRow>(db, "SELECT * FROM prompts WHERE id = ?", promptId);
  if (!prompt) throw notFound("Prompt");
  return prompt;
}

async function getAnswer(db: D1Database, answerId: number): Promise<AnswerRow> {
  const answer = await one<AnswerRow>(db, "SELECT * FROM answers WHERE id = ?", answerId);
  if (!answer) throw notFound("Answer");
  return answer;
}

export interface AnswerOut {
  id: number;
  display_text: string;
  prior_count: number;
  /** Fixed points the answer always scores, or null when it is scored by rarity. */
  points: number | null;
  /** How many players gave this answer. */
  count: number;
  /**
   * The points this answer's real popularity gives (rarity among players' answers only, no
   * priors), or null before the prompt has min_sample answers or if nobody gave it.
   */
  suggested_points: number | null;
  is_gem: boolean;
  trivia: string | null;
  /** Normalised extra aliases (the display text always matches too). */
  aliases: string[];
  played: boolean;
}

type AnswerStatsRow = AnswerRow & { played: number; count: number };

/** The tier points of `mine` among players' answers; null without enough answers. */
export function suggestedPoints(counts: number[], mine: number, minSample: number): number | null {
  const total = counts.reduce((s, c) => s + c, 0);
  if (mine === 0 || total < minSample) return null;
  const morePopular = counts.reduce((s, c) => (c > mine ? s + c : s), 0);
  return tierFor(morePopular / total).points;
}

function toAnswerOut(a: AnswerStatsRow, aliases: string[], suggested: number | null): AnswerOut {
  const display = normalize(a.display_text);
  return {
    id: a.id,
    display_text: a.display_text,
    prior_count: a.prior_count,
    points: a.points,
    count: a.count,
    suggested_points: suggested,
    is_gem: bool(a.is_gem),
    trivia: a.trivia,
    aliases: aliases.filter((x) => x !== display),
    played: bool(a.played),
  };
}

const ANSWER_SELECT = `SELECT a.*, coalesce(s.count, 0) AS count,
       EXISTS (SELECT 1 FROM play_answers pa WHERE pa.answer_id = a.id) AS played
  FROM answers a LEFT JOIN answer_stats s ON s.answer_id = a.id AND s.prompt_id = a.prompt_id`;

export async function answerOut(db: D1Database, answerId: number): Promise<AnswerOut> {
  const [answerRes, aliasRes, countsRes] = await db.batch([
    q(db, `${ANSWER_SELECT} WHERE a.id = ?`, answerId),
    q(db, "SELECT alias_norm FROM answer_aliases WHERE answer_id = ? ORDER BY alias_norm", answerId),
    q(
      db,
      `SELECT s.count, p.min_sample
         FROM answers a JOIN prompts p ON p.id = a.prompt_id
         LEFT JOIN answer_stats s ON s.prompt_id = a.prompt_id
        WHERE a.id = ?`,
      answerId,
    ),
  ]);
  const answer = rows<AnswerStatsRow>([answerRes], 0)[0];
  if (!answer) throw notFound("Answer");
  const others = rows<{ count: number | null; min_sample: number }>([countsRes], 0);
  const counts = others.map((r) => r.count ?? 0);
  const suggested = suggestedPoints(counts, answer.count, others[0]?.min_sample ?? 30);
  return toAnswerOut(answer, rows<{ alias_norm: string }>([aliasRes], 0).map((r) => r.alias_norm), suggested);
}

export interface PromptOut extends PromptStats {
  id: number;
  text: string;
  rules_note: string | null;
  status: PromptStatus;
  min_sample: number;
  played: boolean;
  answers: AnswerOut[];
}

export async function promptOut(db: D1Database, promptId: number): Promise<PromptOut> {
  const results = await db.batch([
    q(
      db,
      `SELECT p.*, ${PROMPT_PLAYED("p.id")} AS played, ${PROMPT_STATS("p.id")} FROM prompts p WHERE p.id = ?`,
      promptId,
    ),
    q(db, `${ANSWER_SELECT} WHERE a.prompt_id = ? ORDER BY a.prior_count DESC, a.id`, promptId),
    q(db, "SELECT answer_id, alias_norm FROM answer_aliases WHERE prompt_id = ? ORDER BY alias_norm", promptId),
  ]);
  const prompt = rows<PromptRow & PromptStats & { played: number }>(results, 0)[0];
  if (!prompt) throw notFound("Prompt");
  const aliases = new Map<number, string[]>();
  for (const r of rows<{ answer_id: number; alias_norm: string }>(results, 2)) {
    if (!aliases.has(r.answer_id)) aliases.set(r.answer_id, []);
    aliases.get(r.answer_id)!.push(r.alias_norm);
  }
  const answers = rows<AnswerStatsRow>(results, 1);
  const counts = answers.map((a) => a.count);
  return {
    id: prompt.id,
    text: prompt.text,
    rules_note: prompt.rules_note,
    status: prompt.status,
    min_sample: prompt.min_sample,
    played: bool(prompt.played),
    responses: prompt.responses,
    passes: prompt.passes,
    timeouts: prompt.timeouts,
    answers: answers.map((a) =>
      toAnswerOut(a, aliases.get(a.id) ?? [], suggestedPoints(counts, a.count, prompt.min_sample)),
    ),
  };
}

// --------------------------------------------------------------------------- prompts

async function checkPromptText(db: D1Database, text: string, promptId: number | null = null): Promise<string> {
  const clean = text.trim();
  if (!clean) throw new GameError(422, "invalid", "Prompt text is required");
  const clash = await one<{ id: number }>(db, "SELECT id FROM prompts WHERE text = ? AND id != ?", clean, promptId ?? 0);
  if (clash) throw new GameError(409, "prompt_exists", "Another prompt already has this text", { prompt_id: clash.id });
  return clean;
}

const clean = (value: string | null | undefined): string | null => (value ?? "").trim() || null;

export interface PromptIn {
  text: string;
  rules_note?: string | null;
  status?: PromptStatus;
  min_sample?: number;
}

export async function createPrompt(db: D1Database, data: PromptIn): Promise<number> {
  const text = await checkPromptText(db, data.text);
  const res = await q(
    db,
    "INSERT INTO prompts (text, rules_note, status, min_sample) VALUES (?, ?, ?, ?)",
    text,
    clean(data.rules_note),
    data.status ?? "draft",
    data.min_sample ?? 30,
  ).run();
  return res.meta.last_row_id;
}

/** `changes` holds only the fields the client sent. */
export async function updatePrompt(db: D1Database, promptId: number, changes: Partial<PromptIn>): Promise<void> {
  const prompt = await getPrompt(db, promptId);
  const next = { ...prompt };
  if ("text" in changes && changes.text !== undefined && changes.text !== null) {
    next.text = await checkPromptText(db, changes.text, prompt.id);
  }
  if ("rules_note" in changes) next.rules_note = clean(changes.rules_note);
  if (changes.status != null) next.status = changes.status;
  if (changes.min_sample != null) next.min_sample = changes.min_sample;
  await q(
    db,
    "UPDATE prompts SET text = ?, rules_note = ?, status = ?, min_sample = ? WHERE id = ?",
    next.text,
    next.rules_note,
    next.status,
    next.min_sample,
    prompt.id,
  ).run();
}

export async function deletePrompt(db: D1Database, promptId: number): Promise<void> {
  await getPrompt(db, promptId);
  const played = await one<{ played: number }>(db, `SELECT ${PROMPT_PLAYED("?1")} AS played`, promptId);
  if (bool(played?.played)) {
    throw new GameError(409, "prompt_in_use", "This prompt has been scheduled or played. Retire it instead of deleting it.");
  }
  await q(db, "DELETE FROM prompts WHERE id = ?", promptId).run();
}

// --------------------------------------------------------------------------- answers

/**
 * The alias writes that make an answer's alias rows exactly {display text} ∪ extra,
 * normalised. Throws 409 alias_conflict before anything is written if another answer
 * of the prompt already owns one of them.
 */
async function aliasWrites(
  db: D1Database,
  promptId: number,
  answerId: number | null,
  displayText: string,
  extra: readonly string[],
  answerIdSql: string,
  answerIdParams: (string | number)[],
): Promise<D1PreparedStatement[]> {
  const existing = await all<{ id: number; answer_id: number; alias_norm: string }>(
    db,
    "SELECT id, answer_id, alias_norm FROM answer_aliases WHERE prompt_id = ?",
    promptId,
  );
  const mine = new Map(existing.filter((r) => r.answer_id === answerId).map((r) => [r.alias_norm, r]));
  const others = new Map(existing.filter((r) => r.answer_id !== answerId).map((r) => [r.alias_norm, r.answer_id]));
  const wanted = new Set([displayText, ...extra].map(normalize));
  wanted.delete("");

  for (const alias of [...wanted].sort()) {
    const ownerId = others.get(alias);
    if (ownerId !== undefined) {
      const owner = await one<{ display_text: string }>(db, "SELECT display_text FROM answers WHERE id = ?", ownerId);
      throw new GameError(409, "alias_conflict", `${pyRepr(alias)} already matches the answer ${pyRepr(owner?.display_text)}`, {
        alias,
        answer_id: ownerId,
      });
    }
  }
  const writes: D1PreparedStatement[] = [];
  const removed = [...mine.values()].filter((r) => !wanted.has(r.alias_norm)).map((r) => r.id);
  if (removed.length) {
    writes.push(q(db, "DELETE FROM answer_aliases WHERE id IN (SELECT value FROM json_each(?))", jsonList(removed)));
  }
  const added = [...wanted].filter((a) => !mine.has(a));
  if (added.length) {
    writes.push(
      q(
        db,
        `INSERT INTO answer_aliases (answer_id, prompt_id, alias_norm)
         SELECT ${answerIdSql}, ?, j.value FROM json_each(?) j`,
        ...answerIdParams,
        promptId,
        jsonList(added),
      ),
    );
  }
  return writes;
}

async function checkDisplay(db: D1Database, promptId: number, text: string, answerId: number | null = null): Promise<string> {
  const clean = text.trim();
  if (!normalize(clean)) throw new GameError(422, "invalid", "Answer text needs at least one letter or digit");
  const clash = await one<{ id: number }>(
    db,
    "SELECT id FROM answers WHERE prompt_id = ? AND display_text = ? AND id != ?",
    promptId,
    clean,
    answerId ?? 0,
  );
  if (clash) {
    throw new GameError(409, "answer_exists", `This prompt already has the answer ${pyRepr(clean)}`, { answer_id: clash.id });
  }
  return clean;
}

export interface AnswerIn {
  display_text: string;
  prior_count?: number;
  /** Fixed points (10/30/60/85/100), or null to score by rarity. */
  points?: number | null;
  is_gem?: boolean;
  trivia?: string | null;
  aliases?: string[] | null;
}

export async function createAnswer(db: D1Database, promptId: number, data: AnswerIn): Promise<number> {
  await getPrompt(db, promptId);
  const display = await checkDisplay(db, promptId, data.display_text);
  const aliases = await aliasWrites(
    db,
    promptId,
    null,
    display,
    data.aliases ?? [],
    "(SELECT id FROM answers WHERE prompt_id = ? AND display_text = ?)",
    [promptId, display],
  );
  const [inserted] = await db.batch([
    q(
      db,
      "INSERT INTO answers (prompt_id, display_text, prior_count, points, is_gem, trivia) VALUES (?, ?, ?, ?, ?, ?)",
      promptId,
      display,
      data.prior_count ?? 0,
      data.points ?? null,
      data.is_gem ?? false,
      clean(data.trivia),
    ),
    ...aliases,
  ]);
  return inserted.meta.last_row_id;
}

export async function updateAnswer(db: D1Database, answerId: number, changes: Partial<AnswerIn>): Promise<void> {
  const answer = await getAnswer(db, answerId);
  const oldDisplay = normalize(answer.display_text);
  const next = { ...answer };
  if (changes.display_text != null) next.display_text = await checkDisplay(db, answer.prompt_id, changes.display_text, answer.id);
  if (changes.prior_count != null) next.prior_count = changes.prior_count;
  if ("points" in changes) next.points = changes.points ?? null;
  if (changes.is_gem != null) next.is_gem = changes.is_gem ? 1 : 0;
  if ("trivia" in changes) next.trivia = clean(changes.trivia);

  let aliases: D1PreparedStatement[] = [];
  const sync = (extra: string[]) =>
    aliasWrites(db, answer.prompt_id, answer.id, next.display_text, extra, "?", [answer.id]);
  if (changes.aliases != null) {
    aliases = await sync(changes.aliases);
  } else if (normalize(next.display_text) !== oldDisplay) {
    // Renamed: keep the extra aliases and swap the display alias.
    const current = await all<{ alias_norm: string }>(db, "SELECT alias_norm FROM answer_aliases WHERE answer_id = ?", answer.id);
    aliases = await sync(current.map((r) => r.alias_norm).filter((a) => a !== oldDisplay));
  }
  await db.batch([
    q(
      db,
      "UPDATE answers SET display_text = ?, prior_count = ?, points = ?, is_gem = ?, trivia = ? WHERE id = ?",
      next.display_text,
      next.prior_count,
      next.points,
      next.is_gem,
      next.trivia,
      answer.id,
    ),
    ...aliases,
  ]);
}

export async function deleteAnswer(db: D1Database, answerId: number): Promise<void> {
  await getAnswer(db, answerId);
  if (await one(db, "SELECT 1 FROM play_answers WHERE answer_id = ? LIMIT 1", answerId)) {
    throw new GameError(409, "answer_in_use", "Players have already given this answer, so it can't be deleted.");
  }
  await q(db, "DELETE FROM answers WHERE id = ?", answerId).run();
}

// --------------------------------------------------------------------------- CSV import

export interface CsvRow {
  line: number;
  text: string;
  score: number;
  trivia: string | null;
}

export interface CsvLineError {
  line: number;
  message: string;
}

export class CsvImportError extends Error {
  constructor(readonly errors: CsvLineError[]) {
    super(errors.map((e) => `line ${e.line}: ${e.message}`).join("; "));
  }
}

const HEADER_SCORE = new Set(["score", "scores", "points", "prior", "prior_count", "count"]);
const isInt = (v: string) => /^\s*[+-]?\d+(_\d+)*\s*$/.test(v);
const toInt = (v: string) => Number(v.replace(/_/g, ""));

/** Python's str.strip(): its whitespace set, which (unlike trim()) excludes U+FEFF. */
const strip = (s: string) => s.replace(/^(?:[^\S﻿]|[\x1c-\x1f\x85])+|(?:[^\S﻿]|[\x1c-\x1f\x85])+$/gu, "");

/** Parse `answer,score[,trivia]` lines. Throws CsvImportError listing every bad line. */
export function parseAnswerCsv(source: string | Uint8Array): CsvRow[] {
  let text: string;
  if (typeof source === "string") text = source;
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(source); // drops a leading BOM
    } catch {
      throw new CsvImportError([{ line: 0, message: "the file must be UTF-8 text" }]);
    }
  }
  text = text.replace(/^﻿+/, "");

  const rowsOut: CsvRow[] = [];
  const errors: CsvLineError[] = [];
  const seen = new Map<string, number>();
  let first = true;
  let lastLine = 0;
  try {
    for (const { cells: raw, lineNum: line } of readCsv(text)) {
      lastLine = line;
      const cells = raw.map(strip);
      if (!cells.some(Boolean)) continue;
      if (first) {
        first = false;
        if (cells.length >= 2 && !isInt(cells[1]) && HEADER_SCORE.has(cells[1].toLowerCase())) continue; // header row
      }
      if (cells.length !== 2 && cells.length !== 3) {
        errors.push({ line, message: `expected 2 or 3 columns, got ${cells.length} (quote text that contains commas)` });
        continue;
      }
      const [answer, scoreRaw] = cells;
      const trivia = cells.length === 3 && cells[2] ? cells[2] : null;
      const norm = normalize(answer);
      if (!norm) {
        errors.push({ line, message: "answer is empty or has no letters or digits" });
        continue;
      }
      if (!isInt(scoreRaw) || toInt(scoreRaw) < 0) {
        errors.push({ line, message: `score must be a whole number ≥ 0, got ${pyRepr(scoreRaw)}` });
        continue;
      }
      if (seen.has(norm)) {
        errors.push({ line, message: `${pyRepr(answer)} duplicates line ${seen.get(norm)}` });
        continue;
      }
      seen.set(norm, line);
      rowsOut.push({ line, text: answer, score: toInt(scoreRaw), trivia });
    }
  } catch (err) {
    if (!(err instanceof CsvError)) throw err;
    errors.push({ line: lastLine + 1, message: `malformed CSV: ${err.message}` });
  }
  if (rowsOut.length === 0 && errors.length === 0) errors.push({ line: 0, message: "the file has no answers" });
  if (errors.length) throw new CsvImportError(errors);
  return rowsOut;
}

export interface CsvReportRow {
  line: number;
  answer: string;
  score: number;
  trivia: string | null;
  action: "create" | "update" | "unchanged";
  /** The stored display text, when matched through an alias. */
  existing: string | null;
}

export interface CsvReport {
  created: number;
  updated: number;
  unchanged: number;
  rows: CsvReportRow[];
}

/** Upsert answers for one prompt. With `dryRun`, report what would happen and write nothing. */
export async function importAnswersCsv(db: D1Database, promptId: number, csvRows: CsvRow[], dryRun: boolean): Promise<CsvReport> {
  await getPrompt(db, promptId);
  const [answerRes, aliasRes] = await db.batch([
    q(db, "SELECT * FROM answers WHERE prompt_id = ?", promptId),
    q(db, "SELECT answer_id, alias_norm FROM answer_aliases WHERE prompt_id = ?", promptId),
  ]);
  type Known = { id: number | null; display_text: string; prior_count: number; trivia: string | null };
  const answers = new Map<number, Known>(rows<AnswerRow>([answerRes], 0).map((a) => [a.id, { ...a }]));
  const byDisplay = new Map<string, Known>([...answers.values()].map((a) => [a.display_text, a]));
  const byAlias = new Map<string, Known>();
  for (const r of rows<{ answer_id: number; alias_norm: string }>([aliasRes], 0)) {
    const a = answers.get(r.answer_id);
    if (a) byAlias.set(r.alias_norm, a);
  }

  const report: CsvReport = { created: 0, updated: 0, unchanged: 0, rows: [] };
  const errors: CsvLineError[] = [];
  const touched = new Map<Known, number>(); // answer -> first CSV line that matched it
  const creates: { text: string; score: number; trivia: string | null; norm: string }[] = [];
  const updates: { id: number; score: number; trivia: string | null }[] = [];
  for (const row of csvRows) {
    const norm = normalize(row.text);
    let answer = byDisplay.get(row.text) ?? byAlias.get(norm);
    if (answer && touched.has(answer)) {
      errors.push({
        line: row.line,
        message: `${pyRepr(row.text)} is the same answer as line ${touched.get(answer)} (${pyRepr(answer.display_text)})`,
      });
      continue;
    }
    let action: CsvReportRow["action"];
    if (!answer) {
      answer = { id: null, display_text: row.text, prior_count: row.score, trivia: row.trivia };
      creates.push({ text: row.text, score: row.score, trivia: row.trivia, norm });
      byDisplay.set(row.text, answer);
      byAlias.set(norm, answer);
      report.created += 1;
      action = "create";
    } else {
      const triviaChanges = row.trivia !== null && row.trivia !== answer.trivia;
      if (answer.prior_count === row.score && !triviaChanges) {
        report.unchanged += 1;
        action = "unchanged";
      } else {
        answer.prior_count = row.score;
        if (triviaChanges) answer.trivia = row.trivia;
        if (answer.id !== null) updates.push({ id: answer.id, score: answer.prior_count, trivia: answer.trivia });
        report.updated += 1;
        action = "update";
      }
    }
    report.rows.push({
      line: row.line,
      answer: row.text,
      score: row.score,
      trivia: row.trivia,
      action,
      existing: answer.display_text !== row.text ? answer.display_text : null,
    });
    touched.set(answer, row.line);
  }
  if (errors.length) throw new CsvImportError(errors);
  if (dryRun) return report;

  const writes: D1PreparedStatement[] = [];
  if (creates.length) {
    writes.push(
      q(
        db,
        `INSERT INTO answers (prompt_id, display_text, prior_count, trivia)
         SELECT ?1, j.value ->> 'text', j.value ->> 'score', j.value ->> 'trivia' FROM json_each(?2) j`,
        promptId,
        jsonList(creates),
      ),
      q(
        db,
        `INSERT INTO answer_aliases (answer_id, prompt_id, alias_norm)
         SELECT a.id, ?1, j.value ->> 'norm'
           FROM json_each(?2) j JOIN answers a ON a.prompt_id = ?1 AND a.display_text = j.value ->> 'text'`,
        promptId,
        jsonList(creates),
      ),
    );
  }
  if (updates.length) {
    writes.push(
      q(
        db,
        `UPDATE answers SET prior_count = j.value ->> 'score', trivia = j.value ->> 'trivia'
           FROM json_each(?) j WHERE answers.id = j.value ->> 'id'`,
        jsonList(updates),
      ),
    );
  }
  if (writes.length) await db.batch(writes);
  return report;
}
