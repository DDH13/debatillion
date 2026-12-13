#!/usr/bin/env node
// Wipe a D1 database completely, re-apply the migrations and reseed it with the sheet's
// content (backend/seed/wrapped.yaml, or --file), then schedule dailies.
//
//   npm run db:reset -- --url http://localhost:8787                  # local (wrangler dev must be running)
//   npm run db:reset:remote                                           # production: asks you to type the db name
//   npm run db:reset:remote -- --sheet "Wrapped krillion answers.xlsx"   # regenerate wrapped.yaml first
//
// Production needs the deployed URL and admin key: --url / ADMIN_KEY, or PROD_URL= and
// PROD_ADMIN_KEY= in .dev.vars. Every player, play, streak and round is deleted for good.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

const DB = "debatillion";
const { values } = parseArgs({
  options: {
    remote: { type: "boolean", default: false },
    url: { type: "string" },
    sheet: { type: "string" },
    file: { type: "string", default: "backend/seed/wrapped.yaml" },
    schedule: { type: "string", default: "7" },
    yes: { type: "boolean", default: false },
    "persist-to": { type: "string" }, // local only: the --persist-to dir `wrangler dev` uses
  },
});
const where = values.remote ? "--remote" : "--local";
const whereArgs = values.remote || !values["persist-to"] ? [where] : [where, "--persist-to", values["persist-to"]];

function devVar(name) {
  if (!existsSync(".dev.vars")) return undefined;
  const m = new RegExp(`^${name}=(.*)$`, "m").exec(readFileSync(".dev.vars", "utf8"));
  return m ? m[1].trim().replace(/^"(.*)"$/, "$1") : undefined;
}

const url = values.url ?? (values.remote ? devVar("PROD_URL") : "http://localhost:8787");
const key = process.env.ADMIN_KEY ?? devVar(values.remote ? "PROD_ADMIN_KEY" : "ADMIN_KEY");
if (!url) fail("Pass --url https://<the deployed worker> (or set PROD_URL= in .dev.vars).");
if (!key) fail(`Set ADMIN_KEY (or ${values.remote ? "PROD_ADMIN_KEY" : "ADMIN_KEY"}= in .dev.vars).`);

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) fail(`${cmd} failed (exit ${r.status})`);
}

function sql(command) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", DB, ...whereArgs, "--json", "--command", command], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(out).flatMap((r) => r.results ?? []);
}

// Check the server answers with this key before deleting anything.
const probe = await fetch(`${url.replace(/\/+$/, "")}/v1/admin/prompts?limit=1`, { headers: { "X-Admin-Key": key } })
  .catch((err) => fail(`Can't reach ${url}: ${err.message}`));
if (probe.status === 401 || probe.status === 403) fail(`${url} rejected the admin key (HTTP ${probe.status}).`);

if (values.sheet) {
  run("python3", ["scripts/wrapped-sheet-to-yaml.py", values.sheet, "backend/seed/wrapped.yaml"]);
}

if (values.remote && !values.yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `This deletes ALL data in the remote D1 database "${DB}" and reseeds it via ${url}.\n` +
      `Type the database name to continue: `,
  );
  rl.close();
  if (answer.trim() !== DB) fail("Aborted.");
}

// 1. Drop every table (children before parents, so foreign keys never block a drop).
const tables = sql(
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
).map((r) => r.name);
const parents = new Map(tables.map((t) => [t, []]));
for (const r of sql(
  "SELECT m.name AS child, f.\"table\" AS parent FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f " +
    "WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%'",
)) {
  if (r.child !== r.parent) parents.get(r.child)?.push(r.parent);
}
const order = []; // parents first; dropped in reverse
const visit = (t, seen = new Set()) => {
  if (order.includes(t) || seen.has(t)) return;
  seen.add(t);
  for (const p of parents.get(t) ?? []) visit(p, seen);
  order.push(t);
};
tables.forEach((t) => visit(t));
if (order.length) {
  console.log(`Dropping ${order.length} table(s) ${where}: ${[...order].reverse().join(", ")}`);
  sql(["PRAGMA defer_foreign_keys = on", ...order.reverse().map((t) => `DROP TABLE IF EXISTS "${t}"`)].join("; "));
}

// 2. Recreate the schema.
run("npx", ["wrangler", "d1", "migrations", "apply", DB, ...whereArgs], { env: { ...process.env, CI: "1" } });

// 3. Reseed, then schedule dailies once every prompt is in.
const seedEnv = { env: { ...process.env, ADMIN_KEY: key } };
run("node", ["scripts/seed.mjs", "--url", url, "--file", values.file, "--schedule", values.schedule], seedEnv);
console.log("Done.");
