#!/usr/bin/env node
// Import curated content into a running Worker through the admin API, then (optionally)
// schedule daily rounds.
//
//   npm run seed                                       # local `wrangler dev` on :8787
//   ADMIN_KEY=... npm run seed -- --url https://debatillion.<you>.workers.dev
//                                                      # (or PROD_ADMIN_KEY= in .dev.vars)
//   npm run seed -- --file other.yaml --schedule 0
//
// The YAML is parsed here (as YAML 1.1, like the server) and sent as JSON in small
// chunks (at most --chunk prompts and about --max-answers answers per request), so each
// request stays well inside the Workers free plan's CPU limit. A prompt with more answers
// than that is sent in parts; the importer matches it by text, so the parts add up.
// short_names prompts are never split: their one-word aliases depend on every answer.
// Importing is idempotent: re-running updates priors/aliases and deletes nothing.
import { readFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "yaml";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:8787" },
    file: { type: "string", default: "backend/seed/prompts.yaml" },
    schedule: { type: "string", default: "7" },
    chunk: { type: "string", default: "10" },
    "max-answers": { type: "string", default: "200" },
  },
});

function adminKey() {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  // A non-local --url uses the production key, a local one the dev key.
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(values.url);
  const name = local ? "ADMIN_KEY" : "PROD_ADMIN_KEY";
  if (existsSync(".dev.vars")) {
    const match = new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(".dev.vars", "utf8"));
    if (match) return match[1].trim().replace(/^"(.*)"$/, "$1");
  }
  console.error(`Set ADMIN_KEY (or put ${name}=... in .dev.vars).`);
  process.exit(1);
}

const key = adminKey();
const base = values.url.replace(/\/+$/, "");

async function call(path, body) {
  const res = await fetch(`${base}/v1/admin${path}`, {
    method: "POST",
    headers: { "X-Admin-Key": key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`${path}: HTTP ${res.status} ${text}`);
    process.exit(1);
  }
  return JSON.parse(text);
}

const doc = parse(readFileSync(values.file, "utf8"), { version: "1.1", uniqueKeys: false });
const size = Math.max(1, Number(values.chunk));
const maxAnswers = Math.max(1, Number(values["max-answers"]));
const parts = [];
for (const p of doc.prompts ?? []) {
  const answers = p.answers ?? [];
  if (p.short_names || answers.length <= maxAnswers) parts.push(p);
  else for (let i = 0; i < answers.length; i += maxAnswers) parts.push({ ...p, answers: answers.slice(i, i + maxAnswers) });
}
const requests = [];
let batch = [];
let batchAnswers = 0;
for (const p of parts) {
  const n = (p.answers ?? []).length;
  if (batch.length && (batch.length >= size || batchAnswers + n > maxAnswers)) {
    requests.push(batch);
    batch = [];
    batchAnswers = 0;
  }
  batch.push(p);
  batchAnswers += n;
}
requests.push(batch);
const totals = { prompts_created: 0, prompts_updated: 0, answers_created: 0, aliases_created: 0 };
const warnings = [];
for (const prompts of requests) {
  const report = await call("/prompts/import", { prompts });
  for (const k of Object.keys(totals)) totals[k] += report[k];
  warnings.push(...report.warnings);
}
// A prompt sent in parts counts as created once and updated for each later part.
console.log(
  `prompts: +${totals.prompts_created} / ~${totals.prompts_updated}  ` +
    `answers: +${totals.answers_created}  aliases: +${totals.aliases_created}`,
);
for (const w of warnings) console.warn(`warning: ${w}`);

const days = Number(values.schedule);
if (days > 0) {
  const { created, warning } = await call(`/rounds/schedule?days=${days}`);
  for (const r of created) console.log(`Round #${r.number}: ${r.round_date}`);
  console.log(`${created.length} round(s) created`);
  if (warning) console.warn(`warning: ${warning}`);
}
