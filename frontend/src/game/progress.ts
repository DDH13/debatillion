/**
 * Resume without hidden clocks.
 *
 * The backend has no read-only view of a play, and serving an unserved position starts its
 * clock. So the device remembers how far it got: `served` is written *before* each serve call
 * and `resolved` after each outcome. On reload we only re-serve a position we already served.
 */

export interface PlayMeta {
  promptCount?: number;
  title?: string;
}

export interface PromptRecord {
  tier: string | null;
  points: number;
}

export interface PlayProgress {
  served: number;
  resolved: number;
  results: Record<number, PromptRecord>;
  meta?: PlayMeta;
}

export type ResumeDecision =
  | { action: "serve"; position: number }
  | { action: "ready"; position: number; skipResolved: boolean }
  | { action: "finish" };

const key = (playId: string) => `debatillion.play.${playId}`;
const ACTIVE_KEY = "debatillion.activePlay";

function read<T>(k: string): T | null {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(k: string, value: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(value));
  } catch {
    /* storage full or blocked: resume degrades to the no-record path */
  }
}

export function loadProgress(playId: string): PlayProgress | null {
  const p = read<PlayProgress>(key(playId));
  if (!p || typeof p.served !== "number" || typeof p.resolved !== "number") return null;
  return { ...p, results: p.results ?? {} };
}

function update(playId: string, fn: (p: PlayProgress) => void) {
  const p = loadProgress(playId) ?? { served: 0, resolved: 0, results: {} };
  fn(p);
  write(key(playId), p);
}

export function saveMeta(playId: string, meta: PlayMeta) {
  update(playId, (p) => {
    p.meta = { ...p.meta, ...meta };
  });
}

export function markServing(playId: string, position: number) {
  update(playId, (p) => {
    p.served = Math.max(p.served, position);
  });
}

export function markResolved(playId: string, position: number, tier: string | null, points: number) {
  update(playId, (p) => {
    p.served = Math.max(p.served, position);
    p.resolved = Math.max(p.resolved, position);
    p.results[position] = { tier, points };
  });
}

export function progressTotal(p: PlayProgress | null): number {
  if (!p) return 0;
  return Object.values(p.results).reduce((sum, r) => sum + (r.points || 0), 0);
}

export function resumeDecision(p: PlayProgress | null, promptCount: number | undefined): ResumeDecision {
  if (!p || (p.served === 0 && p.resolved === 0)) {
    // No record (another device, cleared storage): wait for NEXT, then walk from 1.
    return { action: "ready", position: 1, skipResolved: true };
  }
  if (p.served > p.resolved) return { action: "serve", position: p.served };
  if (promptCount !== undefined && p.resolved >= promptCount) return { action: "finish" };
  return { action: "ready", position: p.resolved + 1, skipResolved: false };
}

// --- the most recent pack / unlimited play (no endpoint lists plays) --------------------------

export interface ActivePlay {
  playId: string;
  title: string;
}

export function rememberActivePlay(a: ActivePlay) {
  write(ACTIVE_KEY, a);
}

export function activePlay(): ActivePlay | null {
  return read<ActivePlay>(ACTIVE_KEY);
}

export function forgetActivePlay(playId: string) {
  if (activePlay()?.playId === playId) localStorage.removeItem(ACTIVE_KEY);
}
