// Mirrors debatillion/schemas/api.py. UUIDs and dates arrive as strings.

export interface PlayerCreated {
  player_id: string;
  token: string;
}

export interface RoundOut {
  id: number;
  kind: "daily" | "pack" | "unlimited" | string;
  number: number | null;
  round_date: string | null;
  pack_slug?: string | null;
  prompt_count: number;
  played: boolean;
  play_id?: string | null;
  finished: boolean;
}

export interface ArchivePage {
  page: number;
  page_size: number;
  total: number;
  items: RoundOut[];
}

export interface PackOut {
  slug: string;
  title: string;
  description: string | null;
  /** The pack's total approved prompts, not the length of a round. */
  prompt_count: number;
}

export interface PlayStarted {
  play_id: string;
  round: RoundOut;
  counts_for_streak: boolean;
}

export type Outcome = "pending" | "answered" | "passed" | "timed_out";

export interface ServedPrompt {
  position: number;
  prompt_count: number;
  text: string;
  rules_note: string | null;
  served_at: string;
  deadline: string;
  seconds_remaining: number;
  outcome: Outcome;
}

export interface AnswerIn {
  text: string;
  confirm_answer_id?: number | null;
}

export interface AnswerOut {
  status: "accepted" | "suggestion" | "rejected" | "timed_out";
  seconds_remaining: number;
  answer?: string | null;
  tier?: string | null;
  tier_label?: string | null;
  points?: number | null;
  provisional?: boolean | null;
  suggestion_answer_id?: number | null;
  suggestion?: string | null;
}

export interface PassOut {
  outcome: Outcome;
}

export interface TopAnswer {
  answer: string;
  count: number;
  share: number;
}

export interface PromptResult {
  position: number;
  text: string;
  rules_note: string | null;
  outcome: Outcome;
  your_answer: string | null;
  tier: string | null;
  tier_label: string | null;
  points: number;
  provisional: boolean;
  your_count: number;
  your_share: number;
  total_answers: number;
  top_answers: TopAnswer[];
  gem: string | null;
}

export interface PlayResults {
  play_id: string;
  round: RoundOut;
  total_points: number;
  rescored: boolean;
  prompts: PromptResult[];
  share_text: string;
  streak: number | null;
}

export interface Logbook {
  current_streak: number;
  best_streak: number;
  rounds_played: number;
  average_points: number;
  best_points: number;
  last_daily_date: string | null;
}
