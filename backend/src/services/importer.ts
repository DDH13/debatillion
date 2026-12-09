/**
 * Import curated prompts from YAML/JSON.
 *
 * Format:
 *
 *     packs:
 *       - slug: fallacies
 *         title: Fallacies & Rhetoric
 *         description: ...
 *     prompts:
 *       - text: Name a logical fallacy
 *         rules: Latin or English names accepted
 *         pack: fallacies           # optional
 *         status: approved          # draft | approved | retired (default approved)
 *         min_sample: 30            # optional
 *         short_names: true         # optional, for answers that are names (see deriveShortNames)
 *         answers:
 *           - Straw man             # plain string, or:
 *           - text: Ad hominem
 *             aliases: [argumentum ad hominem]
 *             prior: 8
 *             gem: true
 *             trivia: Named for attacking the person, not the argument   # optional
 *
 * Prompts are matched by text and answers by display text, so re-importing
 * updates priors/aliases without deleting anything. YAML is read as YAML 1.1,
 * like PyYAML, so quote display text such as `yes`, `no` or `on`.
 */
import { parse as parseYaml } from "yaml";
import { all, jsonList, q } from "../db";
import { pyRepr, pyStr } from "./errors";
import { normalize } from "./normalize";

export class ContentImportError extends Error {}

export interface ImportReport {
  packs: number;
  prompts_created: number;
  prompts_updated: number;
  answers_created: number;
  aliases_created: number;
  warnings: string[];
}

type Doc = Record<string, unknown>;

export function parseContent(source: string): Doc {
  let data: unknown;
  try {
    data = parseYaml(source, { version: "1.1", uniqueKeys: false, maxAliasCount: 1000 });
  } catch (err) {
    throw new ContentImportError(`invalid YAML/JSON: ${(err as Error).message}`);
  }
  if (!isMapping(data)) throw new ContentImportError("document must be a mapping with 'packs' and/or 'prompts'");
  return data;
}

const isMapping = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);

/** Python's int() on a YAML scalar. */
function toInt(value: unknown, where: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && /^\s*[+-]?\d+(_\d+)*\s*$/.test(value)) return Number(value.replace(/_/g, ""));
  throw new ContentImportError(`${where}: not a whole number: ${pyRepr(value)}`);
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);

interface AnswerSpec {
  text: string;
  aliases: string[];
  prior: number;
  gem: boolean;
  trivia: string | null;
  /** Normalised one-word aliases derived for a `short_names` prompt. */
  derived: string[];
}

function answerSpec(raw: unknown): AnswerSpec {
  if (typeof raw === "string") return { text: raw, aliases: [], prior: 0, gem: false, trivia: null, derived: [] };
  if (isMapping(raw) && raw.text) {
    const trivia = raw.trivia ? pyStr(raw.trivia).trim() || null : null;
    return {
      text: pyStr(raw.text),
      aliases: list(raw.aliases).map(pyStr),
      prior: toInt(raw.prior ?? 0, pyStr(raw.text)),
      gem: Boolean(raw.gem ?? false),
      trivia,
      derived: [],
    };
  }
  throw new ContentImportError(`invalid answer entry: ${pyRepr(raw)}`);
}

const STATUSES = new Set(["draft", "approved", "retired"]);

/** Words that don't identify a school or a person on their own. */
const GENERIC_NAME_WORDS = new Set([
  "school", "schools", "college", "international", "vidyalaya", "vidyalayam", "balika", "maha",
  "girls", "boys", "high", "convent", "ladies", "national", "central", "collegiate", "academy",
  "institute", "university", "preparatory", "preperatory", "primary", "saint", "st", "s",
  "of", "and", "de", "da", "van", "von",
  // surnames too common to identify one person
  "silva", "perera", "fernando",
]);

/**
 * For a `short_names` prompt, give each answer one-word aliases for its distinctive words,
 * so "Wycherly" finds "Wycherly International School" and "Chanidu" finds "Chanidu Ratnayake".
 * A word is distinctive if it is not generic, has at least 4 letters, and comes from only
 * one answer of the prompt. Derived aliases never override an explicit one.
 */
function deriveShortNames(specs: AnswerSpec[], explicit: ReadonlySet<string>): void {
  const words = specs.map(
    (spec) =>
      new Set(
        [spec.text, ...spec.aliases]
          .flatMap((a) => normalize(a).split(" "))
          .filter((w) => w.length >= 4 && !GENERIC_NAME_WORDS.has(w)),
      ),
  );
  const answersUsing = new Map<string, number>();
  for (const set of words) for (const w of set) answersUsing.set(w, (answersUsing.get(w) ?? 0) + 1);
  specs.forEach((spec, i) => {
    spec.derived = [...words[i]].filter((w) => answersUsing.get(w) === 1 && !explicit.has(w));
  });
}

/** Validate everything first, then write it all in one atomic batch. */
export async function importContent(db: D1Database, data: Doc): Promise<ImportReport> {
  const report: ImportReport = {
    packs: 0,
    prompts_created: 0,
    prompts_updated: 0,
    answers_created: 0,
    aliases_created: 0,
    warnings: [],
  };

  const knownPacks = new Set((await all<{ slug: string }>(db, "SELECT slug FROM packs")).map((p) => p.slug));
  const packRows: { slug: string; title: string; description: unknown }[] = [];
  for (const raw of list(data.packs)) {
    if (!isMapping(raw) || !raw.slug || !raw.title) {
      throw new ContentImportError(`pack needs slug and title: ${pyRepr(raw)}`);
    }
    const slug = pyStr(raw.slug);
    packRows.push({ slug, title: pyStr(raw.title), description: raw.description ?? null });
    knownPacks.add(slug);
    report.packs += 1;
  }

  // Validate prompts, then load what already exists for them.
  const prompts: {
    text: string;
    rules: unknown;
    pack: string | null;
    status: string;
    minSample: number;
    shortNames: boolean;
    specs: AnswerSpec[];
  }[] = [];
  for (const raw of list(data.prompts)) {
    const r = isMapping(raw) ? raw : {};
    const text = pyStr(r.text ?? "").trim();
    if (!r.text || !text) throw new ContentImportError(`prompt needs text: ${pyRepr(raw)}`);
    const specs = list(r.answers).map(answerSpec);
    if (specs.length === 0) throw new ContentImportError(`prompt has no answers: ${pyRepr(text)}`);

    // Every alias (including the display text) must map to exactly one answer.
    const owner = new Map<string, string>();
    for (const spec of specs) {
      for (const alias of [spec.text, ...spec.aliases]) {
        const norm = normalize(alias);
        if (!norm) continue;
        const current = owner.get(norm);
        if (current === undefined) owner.set(norm, spec.text);
        else if (current !== spec.text) {
          throw new ContentImportError(
            `${pyRepr(text)}: alias ${pyRepr(alias)} belongs to both ${pyRepr(current)} and ${pyRepr(spec.text)}`,
          );
        }
      }
    }
    const shortNames = Boolean(r.short_names ?? false);
    if (shortNames) deriveShortNames(specs, new Set(owner.keys()));

    const pack = r.pack ? pyStr(r.pack) : null;
    if (pack && !knownPacks.has(pack)) throw new ContentImportError(`${pyRepr(text)}: unknown pack ${pyRepr(pack)}`);
    const status = r.status === undefined ? "approved" : r.status;
    if (typeof status !== "string" || !STATUSES.has(status)) {
      throw new ContentImportError(`${pyRepr(text)}: invalid status ${pyRepr(r.status)}`);
    }
    prompts.push({ text, rules: r.rules ?? null, pack, status, minSample: toInt(r.min_sample ?? 30, text), shortNames, specs });
  }

  const texts = [...new Set(prompts.map((p) => p.text))];
  const [existingPrompts, existingAnswers, existingAliases] = await db.batch([
    q(db, "SELECT text FROM prompts WHERE text IN (SELECT value FROM json_each(?))", jsonList(texts)),
    q(
      db,
      `SELECT p.text AS prompt, a.display_text FROM answers a JOIN prompts p ON p.id = a.prompt_id
        WHERE p.text IN (SELECT value FROM json_each(?))`,
      jsonList(texts),
    ),
    q(
      db,
      `SELECT p.text AS prompt, al.alias_norm, a.display_text
         FROM answer_aliases al JOIN prompts p ON p.id = al.prompt_id JOIN answers a ON a.id = al.answer_id
        WHERE p.text IN (SELECT value FROM json_each(?))`,
      jsonList(texts),
    ),
  ]);
  const promptSeen = new Set((existingPrompts.results as { text: string }[]).map((r) => r.text));
  const answerSeen = new Set(
    (existingAnswers.results as { prompt: string; display_text: string }[]).map((r) => `${r.prompt}\u0000${r.display_text}`),
  );
  // prompt text -> alias -> display text of the answer that owns it
  const aliasOwner = new Map<string, Map<string, string>>();
  for (const r of existingAliases.results as { prompt: string; alias_norm: string; display_text: string }[]) {
    if (!aliasOwner.has(r.prompt)) aliasOwner.set(r.prompt, new Map());
    aliasOwner.get(r.prompt)!.set(r.alias_norm, r.display_text);
  }

  const promptRows = [];
  const answerRows = [];
  const aliasRows = [];
  for (const p of prompts) {
    if (promptSeen.has(p.text)) report.prompts_updated += 1;
    else {
      report.prompts_created += 1;
      promptSeen.add(p.text);
    }
    promptRows.push({
      text: p.text,
      rules: p.rules,
      status: p.status,
      min_sample: p.minSample,
      short_names: p.shortNames ? 1 : 0,
      pack: p.pack,
    });
    if (!aliasOwner.has(p.text)) aliasOwner.set(p.text, new Map());
    const owners = aliasOwner.get(p.text)!;
    for (const spec of p.specs) {
      const key = `${p.text}\u0000${spec.text}`;
      if (!answerSeen.has(key)) {
        report.answers_created += 1;
        answerSeen.add(key);
      }
      answerRows.push({ prompt: p.text, text: spec.text, prior: spec.prior, gem: spec.gem, trivia: spec.trivia });
      const derived = new Set(spec.derived);
      for (const alias of new Set([...[spec.text, ...spec.aliases].map(normalize), ...spec.derived])) {
        if (!alias) continue;
        const current = owners.get(alias);
        if (current === undefined) {
          owners.set(alias, spec.text);
          aliasRows.push({ prompt: p.text, answer: spec.text, alias });
          report.aliases_created += 1;
        } else if (current !== spec.text && !derived.has(alias)) {
          report.warnings.push(`${pyRepr(p.text)}: alias ${pyRepr(alias)} already belongs to another answer; skipped`);
        }
      }
    }
  }

  // Set-based upserts keyed by the natural keys (pack slug, prompt text, answer display
  // text), so a whole import is four statements in one transaction.
  await db.batch([
    q(
      db,
      `INSERT INTO packs (slug, title, description)
       SELECT j.value ->> 'slug', j.value ->> 'title', j.value ->> 'description' FROM json_each(?) j WHERE true
       ON CONFLICT (slug) DO UPDATE SET title = excluded.title, description = excluded.description`,
      jsonList(packRows),
    ),
    q(
      db,
      `INSERT INTO prompts (text, rules_note, status, min_sample, short_names, pack_id)
       SELECT j.value ->> 'text', j.value ->> 'rules', j.value ->> 'status', j.value ->> 'min_sample',
              j.value ->> 'short_names', (SELECT id FROM packs WHERE slug = j.value ->> 'pack')
         FROM json_each(?) j WHERE true
       ON CONFLICT (text) DO UPDATE SET rules_note = excluded.rules_note, status = excluded.status,
              min_sample = excluded.min_sample, short_names = excluded.short_names, pack_id = excluded.pack_id`,
      jsonList(promptRows),
    ),
    q(
      db,
      `INSERT INTO answers (prompt_id, display_text, prior_count, is_gem, trivia)
       SELECT p.id, j.value ->> 'text', j.value ->> 'prior', j.value ->> 'gem', j.value ->> 'trivia'
         FROM json_each(?) j JOIN prompts p ON p.text = j.value ->> 'prompt' WHERE true
       ON CONFLICT (prompt_id, display_text) DO UPDATE SET prior_count = excluded.prior_count,
              is_gem = excluded.is_gem, trivia = coalesce(excluded.trivia, answers.trivia)`,
      jsonList(answerRows),
    ),
    q(
      db,
      `INSERT INTO answer_aliases (answer_id, prompt_id, alias_norm)
       SELECT a.id, p.id, j.value ->> 'alias'
         FROM json_each(?) j
         JOIN prompts p ON p.text = j.value ->> 'prompt'
         JOIN answers a ON a.prompt_id = p.id AND a.display_text = j.value ->> 'answer'
        WHERE true
       ON CONFLICT (prompt_id, alias_norm) DO NOTHING`,
      jsonList(aliasRows),
    ),
  ]);
  return report;
}
