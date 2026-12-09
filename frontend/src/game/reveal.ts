/**
 * The climb to the podium: after an accepted answer a little speaker walks up a staircase,
 * one step per tier, and stops on the answer's tier. Pure geometry and timing on the
 * 160×96 pixel grid that PodiumClimb draws on; the component only renders these frames.
 *
 * Like Krillion's sink, the climb takes the same time whatever the tier, so the pace never
 * gives the result away: a common answer is a slow shuffle onto the first step.
 */
import { TIERS } from "./tiers";

export const REVEAL_RISE_MS = 2600;
export const REVEAL_HOLD_MS = 450;

export const GRID_W = 160;
export const GRID_H = 96;
/** Where the man's feet rest on the floor. */
export const FLOOR_Y = 90;
export const STEP_RISE = 10;
export const STEP_TREAD = 12;
export const FIRST_STEP_X = 20;
/** The staircase is a solid block up to here; the tier labels sit to its right. */
export const STAIR_RIGHT = 100;
/** The lectern on the top step; the man stops behind it. */
export const PODIUM_X = 85;
export const PODIUM_W = 12;
export const CLIMBER_W = 6;
/** Share of each step spent walking across the tread; the rest is the hop up the next riser. */
const WALK_SHARE = 0.55;

export type Pose = "walk" | "hop" | "arrive";

export interface RevealFrame {
  /** Eased step coordinate: 0 = floor, n = standing on step n. */
  s: number;
  /** Steps reached so far, which is also how many steps are lit. */
  step: number;
  pose: Pose;
  /** Sprite's left edge and feet, in grid pixels. */
  x: number;
  y: number;
  done: boolean;
}

export function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

/** Top surface (feet line) of step k; step 0 is the floor. */
export function stepTop(k: number): number {
  return FLOOR_Y - k * STEP_RISE;
}

/** Left edge of step k's riser (k ≥ 1). */
export function stepLeft(k: number): number {
  return FIRST_STEP_X + (k - 1) * STEP_TREAD;
}

/** Where the man stands on step k. */
function standX(k: number): number {
  if (k === 0) return 4;
  if (k === TIERS.length) return PODIUM_X + 3;
  return stepLeft(k) + 2;
}

/** Where he stops walking, at the foot of the next riser. */
function edgeX(k: number): number {
  return stepLeft(k + 1) - CLIMBER_W - 1;
}

export function tierIndex(tierKey: string | null | undefined): number {
  return TIERS.findIndex((t) => t.key === tierKey);
}

export function revealTarget(tierKey: string | null | undefined): number {
  return tierIndex(tierKey) + 1;
}

export function revealFrame(elapsedMs: number, tierKey: string): RevealFrame {
  const target = revealTarget(tierKey);
  const t = Math.min(1, Math.max(0, elapsedMs / REVEAL_RISE_MS));
  const s = target * easeOutQuart(t);
  const done = elapsedMs >= REVEAL_RISE_MS + REVEAL_HOLD_MS;
  if (s >= target) {
    return { s: target, step: target, pose: "arrive", x: standX(target), y: stepTop(target), done };
  }
  const k = Math.floor(s);
  const f = s - k;
  if (f < WALK_SHARE) {
    const p = f / WALK_SHARE;
    return { s, step: k, pose: "walk", x: Math.round(standX(k) + (edgeX(k) - standX(k)) * p), y: stepTop(k), done };
  }
  const h = (f - WALK_SHARE) / (1 - WALK_SHARE);
  return {
    s,
    step: k,
    pose: "hop",
    x: Math.round(edgeX(k) + (standX(k + 1) - edgeX(k)) * h),
    y: Math.round(stepTop(k) - STEP_RISE * easeOutQuad(h)),
    done,
  };
}

/** Votes shown while climbing: each step reached adds its share, ending exactly on the points. */
export function tickedPoints(step: number, finalPoints: number, tierIdx: number): number {
  const target = tierIdx + 1;
  if (target <= 0) return finalPoints;
  return Math.round((finalPoints * Math.min(step, target)) / target);
}
