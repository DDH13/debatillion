/**
 * The state of one play, as a pure reducer. The Play page runs the side effects (API calls)
 * that each phase asks for and feeds the results back in as actions.
 *
 *   ready(k) --NEXT--> serving(k) --SERVED--> answering(k) --accepted/pass/timeout--> resolved(k)
 *   resolved(k) --NEXT--> serving(k+1) ... resolved(N) --NEXT--> finishing --FINISHED--> toResults
 *
 * The server owns the clock. The client deadline only drives the fuse and the auto-submit/pass:
 * when it runs out, whatever is typed in the box is sent (inside the server's grace period),
 * and the prompt is passed only if that doesn't settle it.
 */
import { isApiError } from "../api/client";
import type { AnswerOut, Outcome, ServedPrompt } from "../api/types";
import { isBlocked } from "./cheekyWords";
import type { PromptRecord, ResumeDecision } from "./progress";

export type Feedback =
  | { kind: "none" }
  | { kind: "rejected"; nonce: number }
  /** A fishing word was typed: it is never sent, and the player is told off until they dismiss it. */
  | { kind: "scolded"; word: string; nonce: number }
  | { kind: "suggestion"; text: string; suggestion: string; answerId: number };

export interface PromptOutcome {
  outcome: Outcome;
  tier: string | null;
  tierLabel: string | null;
  points: number;
  provisional: boolean;
  answer: string | null;
  /** True when the server only told us the prompt was already closed. */
  unknownScore?: boolean;
}

export type Phase =
  | { kind: "ready"; position: number; skipResolved: boolean; notice?: string }
  | { kind: "serving"; position: number; skipResolved: boolean }
  | {
      kind: "answering";
      position: number;
      prompt: ServedPrompt;
      deadlineMs: number;
      totalSeconds: number;
      feedback: Feedback;
      submitting: boolean;
      pendingSubmit: { text: string; confirmAnswerId?: number } | null;
      passing: boolean;
      /** The pass was triggered by the local clock running out. */
      expired?: boolean;
      /** The clock ran out while an answer was in flight: pass only if that answer doesn't settle it. */
      expireAfterSubmit?: boolean;
    }
  | {
      kind: "resolved";
      position: number;
      prompt: ServedPrompt | null;
      result: PromptOutcome;
      /** Play the climb to the podium: only for an answer accepted and counted just now. */
      reveal: boolean;
    }
  | { kind: "finishing" }
  | { kind: "toResults" }
  /** The play doesn't exist for this player (another identity, a bad link). */
  | { kind: "gone" }
  | { kind: "error"; message: string; prev: Phase };

export interface PlayState {
  promptCount: number | null;
  total: number;
  tiers: (string | null)[];
  known: Record<number, PromptRecord>;
  phase: Phase;
  attempt: number;
  /** How many times this play has been told off: picks the next line, so it doesn't repeat. */
  scolds?: number;
}

export type PlayAction =
  | { type: "NEXT" }
  | { type: "SERVED"; prompt: ServedPrompt; now: number }
  | { type: "SUBMIT"; text: string }
  | { type: "ANSWER_RESULT"; text: string; result: AnswerOut }
  | { type: "CONFIRM" }
  | { type: "DECLINE" }
  | { type: "DISMISS" }
  | { type: "PASS" }
  /** The local clock ran out. `text` is what was left typed in the answer box, sent as a last answer. */
  | { type: "EXPIRED"; text?: string }
  | { type: "PASS_RESULT"; outcome: Outcome }
  | { type: "FINISHED" }
  | { type: "ERROR"; error: unknown }
  | { type: "RETRY" };

export interface InitOptions {
  promptCount?: number | null;
  decision: ResumeDecision;
  known?: Record<number, PromptRecord>;
  total?: number;
}

export function initPlay({ promptCount = null, decision, known = {}, total = 0 }: InitOptions): PlayState {
  const tiers: (string | null)[] = [];
  for (const [pos, rec] of Object.entries(known)) tiers[Number(pos) - 1] = rec.tier;
  let phase: Phase;
  if (decision.action === "serve") phase = { kind: "serving", position: decision.position, skipResolved: false };
  else if (decision.action === "finish") phase = { kind: "finishing" };
  else phase = { kind: "ready", position: decision.position, skipResolved: decision.skipResolved };
  return { promptCount, total, tiers, known, phase, attempt: 0 };
}

const RESYNC_CODES = new Set(["prompt_open", "out_of_order", "not_served", "unfinished"]);

function missFor(outcome: Outcome): PromptOutcome {
  return { outcome, tier: null, tierLabel: null, points: 0, provisional: false, answer: null };
}

function resolve(state: PlayState, position: number, prompt: ServedPrompt | null, result: PromptOutcome, reveal = false): PlayState {
  const tiers = state.tiers.slice();
  tiers[position - 1] = result.tier;
  const already = state.known[position];
  // Points already counted on this device (a resume) are not counted twice.
  const total = already ? state.total : state.total + result.points;
  const known = { ...state.known, [position]: { tier: result.tier, points: result.points } };
  return { ...state, tiers, total, known, phase: { kind: "resolved", position, prompt, result, reveal: reveal && !already } };
}

function positionOf(phase: Phase): number | null {
  return "position" in phase ? phase.position : null;
}

function promptOf(phase: Phase): ServedPrompt | null {
  return phase.kind === "answering" || phase.kind === "resolved" ? phase.prompt : null;
}

export function playReducer(state: PlayState, action: PlayAction): PlayState {
  const { phase } = state;
  switch (action.type) {
    case "NEXT": {
      if (phase.kind === "ready") {
        return { ...state, phase: { kind: "serving", position: phase.position, skipResolved: phase.skipResolved } };
      }
      if (phase.kind === "resolved") {
        if (state.promptCount !== null && phase.position >= state.promptCount) return { ...state, phase: { kind: "finishing" } };
        return { ...state, phase: { kind: "serving", position: phase.position + 1, skipResolved: false } };
      }
      return state;
    }

    case "SERVED": {
      if (phase.kind !== "serving") return state;
      const p = action.prompt;
      const next = { ...state, promptCount: p.prompt_count };
      if (p.outcome === "pending") {
        const totalSeconds = Math.max(1, Math.round((Date.parse(p.deadline) - Date.parse(p.served_at)) / 1000)) || 25;
        return {
          ...next,
          phase: {
            kind: "answering",
            position: p.position,
            prompt: p,
            deadlineMs: action.now + Math.max(0, p.seconds_remaining) * 1000,
            totalSeconds,
            feedback: { kind: "none" },
            submitting: false,
            pendingSubmit: null,
            passing: false,
          },
        };
      }
      // Already closed on the server.
      if (phase.skipResolved) {
        const tiers = next.tiers.slice();
        if (!(p.position in next.known)) tiers[p.position - 1] = null;
        const s = { ...next, tiers };
        if (p.position >= p.prompt_count) return { ...s, phase: { kind: "finishing" } };
        return { ...s, phase: { kind: "serving", position: p.position + 1, skipResolved: true } };
      }
      const rec = next.known[p.position];
      const result: PromptOutcome = rec
        ? { ...missFor(p.outcome), tier: rec.tier, points: rec.points }
        : { ...missFor(p.outcome), unknownScore: p.outcome === "answered" };
      return resolve(next, p.position, p, result);
    }

    case "SUBMIT": {
      if (phase.kind !== "answering" || phase.submitting || phase.passing) return state;
      const text = action.text.trim();
      if (!text) return state;
      if (isBlocked(text)) {
        const scolds = (state.scolds ?? 0) + 1;
        return { ...state, scolds, phase: { ...phase, feedback: { kind: "scolded", word: text, nonce: scolds } } };
      }
      return { ...state, phase: { ...phase, submitting: true, pendingSubmit: { text }, feedback: { kind: "none" } } };
    }

    case "CONFIRM": {
      if (phase.kind !== "answering" || phase.feedback.kind !== "suggestion" || phase.passing) return state;
      const { text, answerId } = phase.feedback;
      return { ...state, phase: { ...phase, submitting: true, pendingSubmit: { text, confirmAnswerId: answerId } } };
    }

    case "DECLINE":
    case "DISMISS": {
      if (phase.kind !== "answering") return state;
      return { ...state, phase: { ...phase, feedback: { kind: "none" } } };
    }

    case "ANSWER_RESULT": {
      if (phase.kind !== "answering") return state;
      const r = action.result;
      const base = { ...phase, submitting: false, pendingSubmit: null, expireAfterSubmit: false };
      // The clock ran out while this answer was in flight and it didn't settle the prompt: pass now.
      if (phase.expireAfterSubmit && (r.status === "rejected" || r.status === "suggestion")) {
        return { ...state, phase: { ...base, passing: true, expired: true, feedback: { kind: "none" } } };
      }
      switch (r.status) {
        case "accepted":
          return resolve(state, phase.position, phase.prompt, {
            outcome: "answered",
            tier: r.tier ?? null,
            tierLabel: r.tier_label ?? null,
            points: r.points ?? 0,
            provisional: !!r.provisional,
            answer: r.answer ?? action.text,
          }, true);
        case "suggestion":
          return {
            ...state,
            phase: {
              ...base,
              feedback: { kind: "suggestion", text: action.text, suggestion: r.suggestion ?? "", answerId: r.suggestion_answer_id ?? 0 },
            },
          };
        case "rejected": {
          const nonce = phase.feedback.kind === "rejected" ? phase.feedback.nonce + 1 : 1;
          return { ...state, phase: { ...base, feedback: { kind: "rejected", nonce } } };
        }
        case "timed_out":
          return resolve(state, phase.position, phase.prompt, missFor("timed_out"));
      }
      return state;
    }

    case "PASS":
    case "EXPIRED": {
      if (phase.kind !== "answering" || phase.passing) return state;
      if (phase.submitting) {
        // Never race a pass against an answer: the pass could win the 409 and hide the answer's score.
        return action.type === "EXPIRED" ? { ...state, phase: { ...phase, expireAfterSubmit: true } } : state;
      }
      if (action.type === "EXPIRED") {
        // Time's up with an answer still typed: send it, as if Enter had been pressed, and pass
        // only if it doesn't settle the prompt. A fishing word is never sent.
        const text = (action.text ?? "").trim();
        if (text && !isBlocked(text) && phase.feedback.kind !== "scolded") {
          return {
            ...state,
            phase: { ...phase, submitting: true, pendingSubmit: { text }, expireAfterSubmit: true, feedback: { kind: "none" } },
          };
        }
      }
      return { ...state, phase: { ...phase, passing: true, expired: action.type === "EXPIRED", feedback: { kind: "none" } } };
    }

    case "PASS_RESULT": {
      if (phase.kind !== "answering") return state;
      // Inside the server's grace period an auto-pass is recorded as "passed"; to the player it ran out of time.
      const outcome = phase.expired && action.outcome === "passed" ? "timed_out" : action.outcome;
      return resolve(state, phase.position, phase.prompt, missFor(outcome));
    }

    case "FINISHED":
      return { ...state, phase: { kind: "toResults" } };

    case "ERROR": {
      const err = action.error;
      if (isApiError(err, "play_finished")) return { ...state, phase: { kind: "toResults" } };
      const pos = positionOf(phase);
      if (isApiError(err, "already_resolved") && pos !== null) {
        const outcome = (err.extra.outcome as Outcome) || "passed";
        const rec = state.known[pos];
        const result = rec
          ? { ...missFor(outcome), tier: rec.tier, points: rec.points }
          : { ...missFor(outcome), unknownScore: outcome === "answered" };
        return resolve(state, pos, promptOf(phase), result);
      }
      if (isApiError(err, "not_found") && phase.kind === "serving" && phase.position > 1) {
        // Past the end of the round (its length wasn't recorded): finishing will tell the truth.
        return { ...state, phase: { kind: "finishing" } };
      }
      if (isApiError(err, "not_found") || isApiError(err, "http_422")) return { ...state, phase: { kind: "gone" } };
      if (isApiError(err) && RESYNC_CODES.has(err.code)) {
        return {
          ...state,
          phase: { kind: "ready", position: 1, skipResolved: true, notice: "The house lost its place. We'll pick up where you left off." },
        };
      }
      const message = err instanceof Error ? err.message : "Something went wrong";
      return { ...state, phase: { kind: "error", message, prev: phase.kind === "error" ? phase.prev : phase } };
    }

    case "RETRY": {
      if (phase.kind !== "error") return state;
      return { ...state, phase: phase.prev, attempt: state.attempt + 1 };
    }
  }
  return state;
}
