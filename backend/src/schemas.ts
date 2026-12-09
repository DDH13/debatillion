/**
 * Request bodies. Responses are typed where they're built (services/*).
 * Uses zod/mini, which tree-shakes to a fraction of full zod's size in the Worker bundle.
 */
import { z } from "zod/mini";

export const PROMPT_STATUSES = ["draft", "approved", "retired"] as const;

const str = (min: number, max: number) => z.string().check(z.minLength(min), z.maxLength(max));
const optNull = <T extends z.core.SomeType>(schema: T) => z.optional(z.nullable(schema));
const intBetween = (min: number, max = Number.MAX_SAFE_INTEGER) => z.int().check(z.gte(min), z.lte(max));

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
  pack_slug: optNull(z.string()),
  status: z.optional(z.enum(PROMPT_STATUSES)),
  min_sample: z.optional(intBetween(1, 100_000)),
});

/** Only the fields sent are changed. Send `pack_slug: null` to remove the prompt from its pack. */
export const AdminPromptPatch = z.object({
  text: optNull(str(1, 300)),
  rules_note: optNull(str(0, 500)),
  pack_slug: optNull(z.string()),
  status: optNull(z.enum(PROMPT_STATUSES)),
  min_sample: optNull(intBetween(1, 100_000)),
});

export const AdminAnswerIn = z.object({
  display_text: str(1, 200),
  prior_count: z.optional(intBetween(0)),
  is_gem: z.optional(z.boolean()),
  trivia: optNull(str(0, 1000)),
  aliases: z.optional(z.array(z.string())),
});

/** Only the fields sent are changed. `aliases`, when sent, replaces the full list of extra aliases. */
export const AdminAnswerPatch = z.object({
  display_text: optNull(str(1, 200)),
  prior_count: optNull(intBetween(0)),
  is_gem: optNull(z.boolean()),
  trivia: optNull(str(0, 1000)),
  aliases: optNull(z.array(z.string())),
});
