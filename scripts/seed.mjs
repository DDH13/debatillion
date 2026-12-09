#!/usr/bin/env node
// Import curated content into a running Worker through the admin API, then (optionally)
// schedule daily rounds.
//
//   npm run seed                                       # local `wrangler dev` on :8787
//   ADMIN_KEY=... npm run seed -- --url https://debatillion.<you>.workers.dev
//   npm run seed -- --file other.yaml --schedule 0
//
// The YAML is parsed here (as YAML 1.1, like the server) and sent as JSON in small
// chunks, so each request stays well inside the Workers free plan's CPU limit.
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
  },
});

function adminKey() {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  if (existsSync(".dev.vars")) {
    const match = /^ADMIN_KEY=(.*)$/m.exec(readFileSync(".dev.vars", "utf8"));
    if (match) return match[1].trim().replace(/^"(.*)"$/, "$1");
  }
  console.error("Set ADMIN_KEY (or put ADMIN_KEY=... in .dev.vars for local dev).");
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
const prompts = doc.prompts ?? [];
const size = Math.max(1, Number(values.chunk));
const totals = { packs: 0, prompts_created: 0, prompts_updated: 0, answers_created: 0, aliases_created: 0 };
const warnings = [];
for (let i = 0; i === 0 || i < prompts.length; i += size) {
  const part = { prompts: prompts.slice(i, i + size), ...(i === 0 ? { packs: doc.packs ?? [] } : {}) };
  const report = await call("/prompts/import", part);
  for (const k of Object.keys(totals)) totals[k] += report[k];
  warnings.push(...report.warnings);
}
console.log(
  `packs: ${totals.packs}  prompts: +${totals.prompts_created} / ~${totals.prompts_updated}  ` +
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
