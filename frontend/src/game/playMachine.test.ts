import { describe, it, expect } from "vitest";
import { initPlay, playReducer, type PlayState } from "./playMachine";
import { ApiError } from "../api/client";
import type { ServedPrompt } from "../api/types";

const NOW = 1_000_000;

function served(position: number, over: Partial<ServedPrompt> = {}): ServedPrompt {
  return {
    position,
    prompt_count: 7,
    text: `Prompt ${position}`,
    rules_note: null,
    served_at: "2026-12-05T10:00:00Z",
    deadline: "2026-12-05T10:00:25Z",
    seconds_remaining: 25,
    outcome: "pending",
    ...over,
  };
}

function answering(pos = 1): PlayState {
  let s = initPlay({ promptCount: 7, decision: { action: "ready", position: pos, skipResolved: false } });
  s = playReducer(s, { type: "NEXT" });
  return playReducer(s, { type: "SERVED", prompt: served(pos), now: NOW });
}

describe("playMachine", () => {
  it("starts on a ready card and only serves on NEXT", () => {
    const s = initPlay({ promptCount: 7, decision: { action: "ready", position: 1, skipResolved: false } });
    expect(s.phase).toEqual({ kind: "ready", position: 1, skipResolved: false });
    const s2 = playReducer(s, { type: "NEXT" });
    expect(s2.phase).toEqual({ kind: "serving", position: 1, skipResolved: false });
  });

  it("a resume decision to serve goes straight to serving", () => {
    const s = initPlay({ promptCount: 7, decision: { action: "serve", position: 4 } });
    expect(s.phase).toEqual({ kind: "serving", position: 4, skipResolved: false });
  });

  it("sets the local deadline from seconds_remaining and the fuse length from the server clock", () => {
    const s = playReducer(
      playReducer(initPlay({ promptCount: 7, decision: { action: "serve", position: 2 } }), { type: "NONE" } as never),
      { type: "SERVED", prompt: served(2, { seconds_remaining: 10.5 }), now: NOW },
    );
    expect(s.phase.kind).toBe("answering");
    if (s.phase.kind !== "answering") return;
    expect(s.phase.deadlineMs).toBe(NOW + 10_500);
    expect(s.phase.totalSeconds).toBe(25);
    expect(s.promptCount).toBe(7);
  });

  it("accepts an answer: stamp, total and square", () => {
    let s = answering(1);
    s = playReducer(s, { type: "SUBMIT", text: "BP" });
    expect(s.phase.kind === "answering" && s.phase.submitting).toBe(true);
    s = playReducer(s, {
      type: "ANSWER_RESULT",
      text: "BP",
      result: { status: "accepted", seconds_remaining: 12, answer: "British Parliamentary", tier: "rare_rebuttal", tier_label: "Rare Rebuttal", points: 60, provisional: true },
    });
    expect(s.phase).toMatchObject({ kind: "resolved", position: 1, result: { tier: "rare_rebuttal", points: 60, provisional: true, answer: "British Parliamentary", outcome: "answered" } });
    expect(s.total).toBe(60);
    expect(s.tiers[0]).toBe("rare_rebuttal");
  });

  it("rejected keeps the clock and the prompt open, with no penalty", () => {
    let s = answering(1);
    const deadline = s.phase.kind === "answering" ? s.phase.deadlineMs : 0;
    s = playReducer(s, { type: "SUBMIT", text: "nonsense" });
    s = playReducer(s, { type: "ANSWER_RESULT", text: "nonsense", result: { status: "rejected", seconds_remaining: 20 } });
    expect(s.phase).toMatchObject({ kind: "answering", submitting: false, deadlineMs: deadline, feedback: { kind: "rejected" } });
    expect(s.total).toBe(0);
    const nonce = s.phase.kind === "answering" && s.phase.feedback.kind === "rejected" ? s.phase.feedback.nonce : -1;
    s = playReducer(s, { type: "ANSWER_RESULT", text: "nonsense", result: { status: "rejected", seconds_remaining: 19 } });
    expect(s.phase.kind === "answering" && s.phase.feedback.kind === "rejected" && s.phase.feedback.nonce).toBe(nonce + 1);
  });

  it("suggestion: YES resends the same text with the answer id", () => {
    let s = answering(1);
    s = playReducer(s, { type: "ANSWER_RESULT", text: "lincon douglas", result: { status: "suggestion", seconds_remaining: 15, suggestion: "Lincoln-Douglas", suggestion_answer_id: 42 } });
    expect(s.phase).toMatchObject({ kind: "answering", feedback: { kind: "suggestion", text: "lincon douglas", suggestion: "Lincoln-Douglas", answerId: 42 } });
    s = playReducer(s, { type: "CONFIRM" });
    expect(s.phase).toMatchObject({ kind: "answering", submitting: true, pendingSubmit: { text: "lincon douglas", confirmAnswerId: 42 } });
  });

  it("suggestion: NO clears it and keeps the prompt open", () => {
    let s = answering(1);
    s = playReducer(s, { type: "ANSWER_RESULT", text: "x", result: { status: "suggestion", seconds_remaining: 15, suggestion: "X", suggestion_answer_id: 1 } });
    s = playReducer(s, { type: "DECLINE" });
    expect(s.phase).toMatchObject({ kind: "answering", submitting: false, feedback: { kind: "none" } });
  });

  it("timeout: local zero asks for a pass, the outcome is a miss", () => {
    let s = answering(3);
    s = playReducer(s, { type: "EXPIRED" });
    expect(s.phase).toMatchObject({ kind: "answering", passing: true });
    s = playReducer(s, { type: "PASS_RESULT", outcome: "timed_out" });
    expect(s.phase).toMatchObject({ kind: "resolved", position: 3, result: { tier: null, points: 0, outcome: "timed_out" } });
    expect(s.phase).toMatchObject({ reveal: false });
    expect(s.tiers[2]).toBeNull();
  });

  it("a local timeout shows as timed out even when the server's grace records a pass", () => {
    let s = answering(1);
    s = playReducer(s, { type: "EXPIRED" });
    s = playReducer(s, { type: "PASS_RESULT", outcome: "passed" });
    expect(s.phase).toMatchObject({ kind: "resolved", result: { outcome: "timed_out" } });
  });

  it("a manual pass stays a pass", () => {
    let s = answering(1);
    s = playReducer(s, { type: "PASS" });
    s = playReducer(s, { type: "PASS_RESULT", outcome: "passed" });
    expect(s.phase).toMatchObject({ kind: "resolved", result: { outcome: "passed" }, reveal: false });
  });

  it("answer status timed_out is a miss", () => {
    let s = answering(1);
    s = playReducer(s, { type: "ANSWER_RESULT", text: "x", result: { status: "timed_out", seconds_remaining: 0 } });
    expect(s.phase).toMatchObject({ kind: "resolved", result: { outcome: "timed_out", points: 0 }, reveal: false });
  });

  it("NEXT after a resolved prompt serves the next one; after the last it finishes", () => {
    let s = answering(6);
    s = playReducer(s, { type: "PASS_RESULT", outcome: "passed" });
    s = playReducer(s, { type: "NEXT" });
    expect(s.phase).toEqual({ kind: "serving", position: 7, skipResolved: false });
    s = playReducer(s, { type: "SERVED", prompt: served(7), now: NOW });
    s = playReducer(s, { type: "PASS_RESULT", outcome: "passed" });
    s = playReducer(s, { type: "NEXT" });
    expect(s.phase).toEqual({ kind: "finishing" });
  });

  it("serving an already-closed prompt shows it as resolved, with known points from the device", () => {
    let s = initPlay({ promptCount: 7, decision: { action: "serve", position: 2 }, known: { 2: { tier: "esoteric_theory", points: 85 } }, total: 85 });
    s = playReducer(s, { type: "SERVED", prompt: served(2, { outcome: "answered", seconds_remaining: 0 }), now: NOW });
    expect(s.phase).toMatchObject({ kind: "resolved", position: 2, result: { outcome: "answered", tier: "esoteric_theory", points: 85 }, reveal: false });
    expect(s.total).toBe(85); // not double-counted
  });

  it("skipResolved walks past closed prompts and stops at the first open one", () => {
    let s = initPlay({ promptCount: 3, decision: { action: "ready", position: 1, skipResolved: true } });
    s = playReducer(s, { type: "NEXT" });
    s = playReducer(s, { type: "SERVED", prompt: served(1, { outcome: "answered", prompt_count: 3 }), now: NOW });
    expect(s.phase).toEqual({ kind: "serving", position: 2, skipResolved: true });
    s = playReducer(s, { type: "SERVED", prompt: served(2, { prompt_count: 3 }), now: NOW });
    expect(s.phase.kind).toBe("answering");
  });

  it("skipResolved past the last prompt finishes", () => {
    let s = initPlay({ promptCount: 1, decision: { action: "ready", position: 1, skipResolved: true } });
    s = playReducer(s, { type: "NEXT" });
    s = playReducer(s, { type: "SERVED", prompt: served(1, { outcome: "passed", prompt_count: 1 }), now: NOW });
    expect(s.phase).toEqual({ kind: "finishing" });
  });

  it("already_resolved on answer or pass treats the prompt as resolved", () => {
    let s = answering(2);
    s = playReducer(s, { type: "ERROR", error: new ApiError(409, "already_resolved", "done", { outcome: "timed_out" }) });
    expect(s.phase).toMatchObject({ kind: "resolved", position: 2, result: { outcome: "timed_out", points: 0 }, reveal: false });
  });

  it("an accept for a prompt already counted on this device does not replay the climb", () => {
    let s = initPlay({ promptCount: 7, decision: { action: "serve", position: 1 }, known: { 1: { tier: "fine_point", points: 30 } }, total: 30 });
    s = playReducer(s, { type: "SERVED", prompt: served(1), now: NOW });
    s = playReducer(s, {
      type: "ANSWER_RESULT", text: "x",
      result: { status: "accepted", seconds_remaining: 3, answer: "X", tier: "fine_point", tier_label: "Fine Point", points: 30, provisional: false },
    });
    expect(s.phase).toMatchObject({ kind: "resolved", reveal: false });
    expect(s.total).toBe(30);
  });

  it("play_finished goes to results", () => {
    const s = playReducer(answering(2), { type: "ERROR", error: new ApiError(409, "play_finished", "x") });
    expect(s.phase).toEqual({ kind: "toResults" });
  });

  it.each(["prompt_open", "out_of_order", "not_served", "unfinished"])("%s re-syncs from prompt 1 on NEXT", (code) => {
    const s = playReducer(answering(4), { type: "ERROR", error: new ApiError(409, code, "x") });
    expect(s.phase).toEqual({ kind: "ready", position: 1, skipResolved: true, notice: expect.any(String) });
  });

  it("other errors show a retryable error", () => {
    const s = playReducer(answering(4), { type: "ERROR", error: new Error("network down") });
    expect(s.phase).toMatchObject({ kind: "error", message: "network down" });
    const r = playReducer(s, { type: "RETRY" });
    expect(r.phase.kind).toBe("answering");
  });

  it("PASS is ignored while an answer is in flight", () => {
    let s = answering(1);
    s = playReducer(s, { type: "SUBMIT", text: "x" });
    s = playReducer(s, { type: "PASS" });
    expect(s.phase).toMatchObject({ kind: "answering", passing: false, submitting: true });
  });

  it("expiry during an in-flight answer waits for it, then passes only if still open", () => {
    let s = answering(1);
    s = playReducer(s, { type: "SUBMIT", text: "x" });
    s = playReducer(s, { type: "EXPIRED" });
    expect(s.phase).toMatchObject({ kind: "answering", passing: false });
    const accepted = playReducer(s, {
      type: "ANSWER_RESULT", text: "x",
      result: { status: "accepted", seconds_remaining: 0, answer: "X", tier: "fine_point", tier_label: "Fine Point", points: 30, provisional: false },
    });
    expect(accepted.phase).toMatchObject({ kind: "resolved", result: { points: 30 } });
    const rejected = playReducer(s, { type: "ANSWER_RESULT", text: "x", result: { status: "rejected", seconds_remaining: 0 } });
    expect(rejected.phase).toMatchObject({ kind: "answering", passing: true, expired: true });
  });

  it("expiry with an answer typed sends it instead of passing", () => {
    let s = answering(1);
    s = playReducer(s, { type: "EXPIRED", text: "  Straw man " });
    expect(s.phase).toMatchObject({ kind: "answering", submitting: true, passing: false, expireAfterSubmit: true, pendingSubmit: { text: "Straw man" } });
    const accepted = playReducer(s, {
      type: "ANSWER_RESULT", text: "Straw man",
      result: { status: "accepted", seconds_remaining: 0, answer: "Straw man", tier: "fine_point", tier_label: "Fine Point", points: 30, provisional: false },
    });
    expect(accepted.phase).toMatchObject({ kind: "resolved", result: { outcome: "answered", points: 30 } });
    for (const result of [
      { status: "rejected" as const, seconds_remaining: 0 },
      { status: "suggestion" as const, seconds_remaining: 0, suggestion: "Strawman", suggestion_answer_id: 3 },
    ]) {
      const missed = playReducer(s, { type: "ANSWER_RESULT", text: "Straw man", result });
      expect(missed.phase).toMatchObject({ kind: "answering", passing: true, expired: true, feedback: { kind: "none" } });
    }
  });

  it("expiry with an empty box, or only spaces, passes", () => {
    for (const text of [undefined, "", "   "]) {
      const s = playReducer(answering(1), { type: "EXPIRED", text });
      expect(s.phase).toMatchObject({ kind: "answering", passing: true, expired: true, submitting: false });
    }
  });

  it("expiry never sends a fishing word: it passes", () => {
    const s = playReducer(answering(1), { type: "EXPIRED", text: "Ronos" });
    expect(s.phase).toMatchObject({ kind: "answering", passing: true, expired: true, pendingSubmit: null });
  });

  it("not_found on a later serve goes to finishing (the round is shorter than recorded)", () => {
    let s = initPlay({ promptCount: null, decision: { action: "ready", position: 4, skipResolved: false } });
    s = playReducer(s, { type: "NEXT" });
    s = playReducer(s, { type: "ERROR", error: new ApiError(404, "not_found", "Prompt position not found") });
    expect(s.phase).toEqual({ kind: "finishing" });
  });

  it.each([
    [404, "not_found"],
    [422, "http_422"],
  ])("%s %s elsewhere is a dead end with an exit, not an endless retry", (status, code) => {
    const s = playReducer({ ...answering(1), phase: { kind: "finishing" } }, { type: "ERROR", error: new ApiError(status, code, "x") });
    expect(s.phase).toEqual({ kind: "gone" });
  });

  it("FINISHED moves to done", () => {
    const s = playReducer({ ...answering(1), phase: { kind: "finishing" } }, { type: "FINISHED" });
    expect(s.phase).toEqual({ kind: "toResults" });
  });

  describe("fishing words", () => {
    const fb = (s: PlayState) => (s.phase.kind === "answering" ? s.phase.feedback : null);

    it("scolds a blocked word without sending it", () => {
      const s = playReducer(answering(1), { type: "SUBMIT", text: "Ronos" });
      expect(fb(s)).toEqual({ kind: "scolded", word: "Ronos", nonce: 1 });
      expect(s.phase.kind === "answering" && s.phase.pendingSubmit).toBeNull();
      expect(s.phase.kind === "answering" && s.phase.submitting).toBe(false);
    });

    it("keeps counting across dismissals and remembers the word typed", () => {
      let s = playReducer(answering(1), { type: "SUBMIT", text: "Ronos" });
      s = playReducer(s, { type: "DISMISS" });
      s = playReducer(s, { type: "SUBMIT", text: "sonos!" });
      expect(fb(s)).toEqual({ kind: "scolded", word: "sonos!", nonce: 2 });
    });

    it("DECLINE and DISMISS clear the scolding", () => {
      const scolded = playReducer(answering(1), { type: "SUBMIT", text: "bonos" });
      expect(fb(playReducer(scolded, { type: "DECLINE" }))).toEqual({ kind: "none" });
      expect(fb(playReducer(scolded, { type: "DISMISS" }))).toEqual({ kind: "none" });
    });

    it("lets the clock run out while scolded", () => {
      const s = playReducer(playReducer(answering(1), { type: "SUBMIT", text: "Ronos" }), { type: "EXPIRED" });
      expect(s.phase.kind === "answering" && s.phase.passing && s.phase.expired).toBe(true);
      expect(fb(s)).toEqual({ kind: "none" });
    });

    it("lets the player pass while scolded", () => {
      const s = playReducer(playReducer(answering(1), { type: "SUBMIT", text: "Ronos" }), { type: "PASS" });
      expect(s.phase.kind === "answering" && s.phase.passing).toBe(true);
    });

    it("still sends a normal answer", () => {
      const s = playReducer(answering(1), { type: "SUBMIT", text: "Straw man" });
      expect(s.phase.kind === "answering" && s.phase.pendingSubmit).toEqual({ text: "Straw man" });
    });
  });
});
