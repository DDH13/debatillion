import { describe, it, expect } from "vitest";
import {
  loadProgress, markServing, markResolved, resumeDecision, saveMeta, rememberActivePlay, activePlay, forgetActivePlay,
} from "./progress";

describe("progress", () => {
  it("records serving before resolving", () => {
    markServing("p", 1);
    expect(loadProgress("p")).toMatchObject({ served: 1, resolved: 0 });
    markResolved("p", 1, "rare_rebuttal", 60);
    expect(loadProgress("p")).toMatchObject({ served: 1, resolved: 1, results: { 1: { tier: "rare_rebuttal", points: 60 } } });
  });

  it("never lowers counters", () => {
    markServing("p", 3);
    markServing("p", 2);
    markResolved("p", 2, null, 0);
    expect(loadProgress("p")).toMatchObject({ served: 3, resolved: 2 });
  });

  it("keeps meta alongside progress", () => {
    saveMeta("p", { promptCount: 5, title: "Pack · Formats" });
    markServing("p", 1);
    expect(loadProgress("p")?.meta).toEqual({ promptCount: 5, title: "Pack · Formats" });
  });

  it("with no record, waits for NEXT and walks from 1 skipping resolved prompts", () => {
    expect(resumeDecision(null, 7)).toEqual({ action: "ready", position: 1, skipResolved: true });
  });

  it("re-serves an open prompt (its clock is already running)", () => {
    markServing("p", 3);
    markResolved("p", 2, null, 0);
    expect(resumeDecision(loadProgress("p"), 7)).toEqual({ action: "serve", position: 3 });
  });

  it("never serves an unserved position when a record exists", () => {
    markServing("p", 2);
    markResolved("p", 2, "fine_point", 30);
    const d = resumeDecision(loadProgress("p"), 7);
    expect(d).toEqual({ action: "ready", position: 3, skipResolved: false });
  });

  it("finishes when every prompt is resolved", () => {
    markServing("p", 3);
    markResolved("p", 3, null, 0);
    expect(resumeDecision(loadProgress("p"), 3)).toEqual({ action: "finish" });
  });

  it("tracks the most recent non-daily play", () => {
    rememberActivePlay({ playId: "x", title: "Unlimited" });
    expect(activePlay()).toEqual({ playId: "x", title: "Unlimited" });
    forgetActivePlay("y");
    expect(activePlay()).not.toBeNull();
    forgetActivePlay("x");
    expect(activePlay()).toBeNull();
  });

  it("survives corrupt storage", () => {
    localStorage.setItem("debatillion.play.bad", "{nope");
    expect(loadProgress("bad")).toBeNull();
  });
});
