/** Request bodies. Responses are typed where they're built (services/*). */
import { z } from "zod";

export const PROMPT_STATUSES = ["draft", "approved", "retired"] as const;

export const PlayerCreate = z.object({
  display_name: z.string().max(40).nullable().optional(),
});

export const AnswerIn = z.object({
  text: z.string().max(200),
  confirm_answer_id: z.number().int().nullable().optional(),
});

export const AdminPromptIn = z.object({
  text: z.string().min(1).max(300),
  rules_note: z.string().max(500).nullable().optional(),
  pack_slug: z.string().nullable().optional(),
  status: z.enum(PROMPT_STATUSES).optional(),
  min_sample: z.number().int().min(1).max(100_000).optional(),
});

/** Only the fields sent are changed. Send `pack_slug: null` to remove the prompt from its pack. */
export const AdminPromptPatch = z.object({
  text: z.string().min(1).max(300).nullable().optional(),
  rules_note: z.string().max(500).nullable().optional(),
  pack_slug: z.string().nullable().optional(),
  status: z.enum(PROMPT_STATUSES).nullable().optional(),
  min_sample: z.number().int().min(1).max(100_000).nullable().optional(),
});

export const AdminAnswerIn = z.object({
  display_text: z.string().min(1).max(200),
  prior_count: z.number().int().min(0).optional(),
  is_gem: z.boolean().optional(),
  trivia: z.string().max(1000).nullable().optional(),
  aliases: z.array(z.string()).optional(),
});

/** Only the fields sent are changed. `aliases`, when sent, replaces the full list of extra aliases. */
export const AdminAnswerPatch = z.object({
  display_text: z.string().min(1).max(200).nullable().optional(),
  prior_count: z.number().int().min(0).nullable().optional(),
  is_gem: z.boolean().nullable().optional(),
  trivia: z.string().max(1000).nullable().optional(),
  aliases: z.array(z.string()).nullable().optional(),
});
