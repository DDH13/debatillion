/** Admin routes (X-Admin-Key): content import, scheduling, rescoring, and the content console. */
import { Hono } from "hono";
import { one } from "../db";
import {
  AdminAnswerIn,
  AdminAnswerPatch,
  AdminPromptIn,
  AdminPromptPatch,
  PROMPT_STATUSES,
  ScheduleDayIn,
  SheetApplyIn,
  SheetLinkIn,
} from "../schemas";
import * as content from "../services/adminContent";
import { addDays, gameDay } from "../services/clock";
import { HttpError } from "../services/errors";
import * as schedule from "../services/schedule";
import { ContentImportError, importContent, parseContent } from "../services/importer";
import { rescoreRound } from "../services/rescore";
import * as sheet from "../services/sheetImport";
import { NOBODY, roundOut, scheduleDailyRounds } from "../services/rounds";
import { boolQuery, intParam, intQuery, jsonBody, requireAdmin, type AppEnv } from "./util";

export const admin = new Hono<AppEnv>();
admin.use("*", requireAdmin);

/** Body: YAML or JSON (format in services/importer.ts). */
admin.post("/prompts/import", async (c) => {
  try {
    return c.json(await importContent(c.get("ctx").db, parseContent(await c.req.text())));
  } catch (err) {
    if (err instanceof ContentImportError) throw new HttpError(422, err.message);
    throw err;
  }
});

admin.post("/rounds/schedule", async (c) => {
  const { db, clock } = c.get("ctx");
  const days = intQuery(c, "days", 7, 1, 366);
  const { created, warning } = await scheduleDailyRounds(db, gameDay(clock), days);
  const out = [];
  for (const r of created) out.push(await roundOut(db, r.id, NOBODY));
  return c.json({ created: out, warning });
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD path or query value that is a real date. */
function dateValue(raw: string | undefined, where: string[]): string {
  if (!raw || !ISO_DATE.test(raw) || addDays(raw, 0) !== raw) {
    throw new HttpError(422, [{ loc: where, msg: "Input should be a date (YYYY-MM-DD)", type: "date_parsing" }]);
  }
  return raw;
}

/** The daily schedule from `from` to `to` (default: a week ago to four weeks ahead, at most a year). */
admin.get("/schedule", async (c) => {
  const { db, clock } = c.get("ctx");
  const today = gameDay(clock);
  const from = c.req.query("from") === undefined ? addDays(today, -7) : dateValue(c.req.query("from"), ["query", "from"]);
  const to = c.req.query("to") === undefined ? addDays(today, 28) : dateValue(c.req.query("to"), ["query", "to"]);
  if (to < from || to > addDays(from, 366)) {
    throw new HttpError(422, [{ loc: ["query", "to"], msg: "Input should be within a year after from", type: "value_error" }]);
  }
  return c.json(await schedule.getSchedule(db, today, from, to));
});

/** Body: {"prompt_ids": [...]}: the day's round, in order. */
admin.put("/schedule/:date", async (c) => {
  const { db, clock } = c.get("ctx");
  const today = gameDay(clock);
  const day = dateValue(c.req.param("date"), ["path", "date"]);
  if (day > addDays(today, 366)) throw new HttpError(422, [{ loc: ["path", "date"], msg: "Input should be within a year", type: "value_error" }]);
  const { prompt_ids } = (await jsonBody(c, ScheduleDayIn))!;
  await schedule.setDay(db, today, day, prompt_ids);
  return c.json(await schedule.getSchedule(db, today, day, day));
});

/** Remove the day's round, so it is picked automatically again. */
admin.delete("/schedule/:date", async (c) => {
  const { db, clock } = c.get("ctx");
  await schedule.clearDay(db, gameDay(clock), dateValue(c.req.param("date"), ["path", "date"]));
  return c.body(null, 204);
});

admin.post("/rounds/:round_id/rescore", async (c) => {
  const db = c.get("ctx").db;
  const roundId = intParam(c, "round_id");
  if (!(await one(db, "SELECT 1 FROM rounds WHERE id = ?", roundId))) throw new HttpError(404, "Round not found");
  return c.json({ round_id: roundId, plays_rescored: await rescoreRound(db, roundId) });
});

// --------------------------------------------------------------------------- content console

admin.get("/prompts", async (c) => {
  const status = c.req.query("status");
  if (status !== undefined && !(PROMPT_STATUSES as readonly string[]).includes(status)) {
    throw new HttpError(422, [{ type: "literal_error", loc: ["query", "status"], msg: "Input should be 'draft', 'approved' or 'retired'" }]);
  }
  const q = c.req.query("q");
  if (q !== undefined && q.length > 200) {
    throw new HttpError(422, [{ type: "string_too_long", loc: ["query", "q"], msg: "String should have at most 200 characters" }]);
  }
  const rows = await content.listPrompts(c.get("ctx").db, {
    status: status as content.PromptSummary["status"] | undefined,
    q,
  });
  return c.json(rows);
});

admin.post("/prompts", async (c) => {
  const db = c.get("ctx").db;
  const body = (await jsonBody(c, AdminPromptIn))!;
  const id = await content.createPrompt(db, body);
  return c.json(await content.promptOut(db, id), 201);
});

admin.get("/prompts/:prompt_id", async (c) => c.json(await content.promptOut(c.get("ctx").db, intParam(c, "prompt_id"))));

admin.patch("/prompts/:prompt_id", async (c) => {
  const db = c.get("ctx").db;
  const promptId = intParam(c, "prompt_id");
  const body = (await jsonBody(c, AdminPromptPatch))!;
  await content.updatePrompt(db, promptId, body as Partial<content.PromptIn>);
  return c.json(await content.promptOut(db, promptId));
});

admin.delete("/prompts/:prompt_id", async (c) => {
  await content.deletePrompt(c.get("ctx").db, intParam(c, "prompt_id"));
  return c.body(null, 204);
});

admin.post("/prompts/:prompt_id/answers", async (c) => {
  const db = c.get("ctx").db;
  const promptId = intParam(c, "prompt_id");
  const body = (await jsonBody(c, AdminAnswerIn))!;
  const id = await content.createAnswer(db, promptId, body);
  return c.json(await content.answerOut(db, id), 201);
});

admin.patch("/answers/:answer_id", async (c) => {
  const db = c.get("ctx").db;
  const answerId = intParam(c, "answer_id");
  const body = (await jsonBody(c, AdminAnswerPatch))!;
  await content.updateAnswer(db, answerId, body as Partial<content.AnswerIn>);
  return c.json(await content.answerOut(db, answerId));
});

admin.delete("/answers/:answer_id", async (c) => {
  await content.deleteAnswer(c.get("ctx").db, intParam(c, "answer_id"));
  return c.body(null, 204);
});

/**
 * Body: raw CSV text, one `answer,score[,trivia]` per line (format in services/adminContent.ts).
 * With `dry_run=true` nothing is saved; the result shows what an import would do.
 */
admin.post("/prompts/:prompt_id/answers/import", async (c) => {
  const promptId = intParam(c, "prompt_id");
  const dryRun = boolQuery(c, "dry_run", false);
  try {
    const rows = content.parseAnswerCsv(new Uint8Array(await c.req.arrayBuffer()));
    const report = await content.importAnswersCsv(c.get("ctx").db, promptId, rows, dryRun);
    return c.json({ dry_run: dryRun, ...report });
  } catch (err) {
    if (err instanceof content.CsvImportError) {
      return c.json({ error: "invalid_csv", detail: err.message, errors: err.errors }, 422);
    }
    throw err;
  }
});

/**
 * Body: {"url": "<Google Sheets link to one tab>"}. Reads the tab (format in
 * services/sheetImport.ts) and returns what importing it would change, writing nothing.
 */
admin.post("/prompts/:prompt_id/answers/sheet/preview", async (c) => {
  const { db, fetch } = c.get("ctx");
  const promptId = intParam(c, "prompt_id");
  const { url } = (await jsonBody(c, SheetLinkIn))!;
  const parsed = sheet.parseSheetCsv(await sheet.fetchSheetCsv(fetch, url));
  return c.json(await sheet.previewSheet(db, promptId, parsed));
});

/** Body: {"rows": [...]}, rows of a preview. Send a short_names prompt's rows in one request. */
admin.post("/prompts/:prompt_id/answers/sheet/apply", async (c) => {
  const promptId = intParam(c, "prompt_id");
  const { rows } = (await jsonBody(c, SheetApplyIn))!;
  try {
    return c.json(await sheet.applySheetRows(c.get("ctx").db, promptId, rows as sheet.SheetApplyRow[]));
  } catch (err) {
    if (err instanceof ContentImportError) throw new HttpError(422, err.message);
    throw err;
  }
});
