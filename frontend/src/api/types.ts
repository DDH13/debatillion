// Mirrors debatillion/schemas/api.py. UUIDs and dates arrive as strings.

export interface PlayerCreated {
  player_id: string;
  token: string;
}

export interface RoundOut {
  id: number;
  kind: "daily" | string;
  number: number | null;
  round_date: string | null;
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

export interface HouseStanding {
  players: number;
  better_than: number;
  buckets: number[];
}

export interface PlayResults {
  play_id: string;
  round: RoundOut;
  total_points: number;
  rescored: boolean;
  prompts: PromptResult[];
  share_text: string;
  streak: number | null;
  house: HouseStanding;
}

export interface Logbook {
  current_streak: number;
  best_streak: number;
  rounds_played: number;
  average_points: number;
  best_points: number;
  last_daily_date: string | null;
}

// ---- admin console (mirrors the Admin* models in schemas/api.py) ----

export type PromptStatus = "draft" | "approved" | "retired";

/** What players did with a prompt. */
export interface AdminPromptStats {
  /** Accepted answers. */
  responses: number;
  passes: number;
  timeouts: number;
}

export interface AdminPromptSummary extends AdminPromptStats {
  id: number;
  text: string;
  status: PromptStatus;
  answer_count: number;
  /** Scheduled in a round or answered by a player: it can be retired but not deleted. */
  played: boolean;
}

export interface AdminAnswer {
  id: number;
  display_text: string;
  /** The answer's score: its starting popularity count (used only when `points` is null). */
  prior_count: number;
  /** Fixed points (10/30/60/85/100) the answer always scores, or null to score by rarity. */
  points: number | null;
  /** How many players gave this answer. */
  count: number;
  /** The points its popularity among players gives; null before min_sample answers or if nobody gave it. */
  suggested_points: number | null;
  is_gem: boolean;
  trivia: string | null;
  /** Normalised extra aliases. The display text always matches too. */
  aliases: string[];
  played: boolean;
}

export interface AdminPrompt extends AdminPromptStats {
  id: number;
  text: string;
  rules_note: string | null;
  status: PromptStatus;
  min_sample: number;
  played: boolean;
  answers: AdminAnswer[];
}

export interface AdminPromptIn {
  text: string;
  rules_note?: string | null;
  status?: PromptStatus;
  min_sample?: number;
}

export interface AdminAnswerIn {
  display_text: string;
  prior_count?: number;
  points?: number | null;
  is_gem?: boolean;
  trivia?: string | null;
  aliases?: string[];
}

export interface AnswerCsvRow {
  line: number;
  answer: string;
  score: number;
  trivia: string | null;
  action: "create" | "update" | "unchanged";
  /** The stored display text, when the row matched an answer through one of its aliases. */
  existing: string | null;
}

export interface AnswerCsvResult {
  dry_run: boolean;
  created: number;
  updated: number;
  unchanged: number;
  rows: AnswerCsvRow[];
}

export interface CsvLineError {
  line: number;
  message: string;
}

// ---- Google Sheet import ----

export interface SheetPlanRow {
  line: number;
  /** The text in the sheet. */
  answer: string;
  /** The stored answer it updates, when matched through an alias or another spelling. */
  existing: string | null;
  points: number;
  aliases: string[];
  trivia: string | null;
  action: "create" | "update" | "unchanged";
}

export interface SheetPreview {
  /** Cell A1 of the tab. */
  question: string;
  created: number;
  updated: number;
  unchanged: number;
  /** Short-name prompts must be imported in one request. */
  short_names: boolean;
  rows: SheetPlanRow[];
  warnings: string[];
}

export interface SheetApplyRow {
  text: string;
  points: number;
  aliases: string[];
  trivia: string | null;
}

export interface SheetApplyResult {
  answers_created: number;
  aliases_created: number;
  warnings: string[];
}

// ---- Daily schedule ----

export interface ScheduledPrompt {
  position: number;
  prompt_id: number;
  text: string;
  status: PromptStatus;
}

export interface ScheduledDay {
  date: string;
  round_id: number | null;
  number: number | null;
  /** Plays started on this round. */
  plays: number;
  /** Not in the past and nobody has started it. */
  editable: boolean;
  prompts: ScheduledPrompt[];
}

export interface Schedule {
  today: string;
  days: ScheduledDay[];
  /** Every daily date each prompt is scheduled on, keyed by prompt id. */
  prompt_days: Record<string, string[]>;
}
