/**
 * Request bodies. Responses are typed where they're built (services/*).
 * Uses zod/mini, which tree-shakes to a fraction of full zod's size in the Worker bundle.
 */
import { z } from "zod/mini";
import { TIER_POINTS } from "./services/scoring";

export const PROMPT_STATUSES = ["draft", "approved", "retired"] as const;

const str = (min: number, max: number) => z.string().check(z.minLength(min), z.maxLength(max));
const optNull = <T extends z.core.SomeType>(schema: T) => z.optional(z.nullable(schema));
const intBetween = (min: number, max = Number.MAX_SAFE_INTEGER) => z.int().check(z.gte(min), z.lte(max));
/** One of the tiers' points. */
const tierPoints = z.int().check(z.refine((v) => TIER_POINTS.includes(v), `Input should be one of ${TIER_POINTS.join(", ")}`));
/** Fixed points, or null to score by rarity. */
const fixedPoints = z.nullable(tierPoints);

export const PlayerCreate = z.object({
  display_name: optNull(str(0, 40)),
});

export const AnswerIn = z.object({
  text: str(0, 200),
  confirm_answer_id: optNull(z.int()),
});

export const AdminPromptIn = z.object({
  text: str(1, 300),
  rules_note: optNull(str(0, 500)),
  status: z.optional(z.enum(PROMPT_STATUSES)),
  min_sample: z.optional(intBetween(1, 100_000)),
});

/** Only the fields sent are changed. */
export const AdminPromptPatch = z.object({
  text: optNull(str(1, 300)),
  rules_note: optNull(str(0, 500)),
  status: optNull(z.enum(PROMPT_STATUSES)),
  min_sample: optNull(intBetween(1, 100_000)),
});

export const AdminAnswerIn = z.object({
  display_text: str(1, 200),
  prior_count: z.optional(intBetween(0)),
  points: z.optional(fixedPoints),
  is_gem: z.optional(z.boolean()),
  trivia: optNull(str(0, 1000)),
  aliases: z.optional(z.array(z.string())),
});

/**
 * Only the fields sent are changed. `aliases`, when sent, replaces the full list of extra aliases.
 * `points: null` clears fixed points (the answer is scored by rarity again).
 */
export const AdminAnswerPatch = z.object({
  display_text: optNull(str(1, 200)),
  prior_count: optNull(intBetween(0)),
  points: z.optional(fixedPoints),
  is_gem: optNull(z.boolean()),
  trivia: optNull(str(0, 1000)),
  aliases: optNull(z.array(z.string())),
});

export const SheetLinkIn = z.object({
  url: str(1, 2000),
});

/** One part of a sheet import: rows from its preview, sent as-is (at most 250 per request). */
export const SheetApplyIn = z.object({
  rows: z.array(
    z.object({
      text: str(1, 200),
      points: tierPoints,
      aliases: z.array(str(1, 200)).check(z.maxLength(100)),
      trivia: z.nullable(str(0, 1000)),
    }),
  ).check(z.minLength(1), z.maxLength(250)),
});

/** A day's round, in order. Limits are checked in services/schedule.ts. */
export const ScheduleDayIn = z.object({
  prompt_ids: z.array(z.int()).check(z.maxLength(50)),
});
