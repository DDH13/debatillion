/**
 * Only the server's clock counts. Game logic takes a `Clock` and never calls `Date.now()`,
 * so tests can drive time with `FakeClock`.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export class FakeClock implements Clock {
  private ms: number;

  constructor(start: Date | string) {
    this.ms = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.ms);
  }

  set(value: Date | string): void {
    this.ms = new Date(value).getTime();
  }

  advance({ days = 0, hours = 0, minutes = 0, seconds = 0 }: AdvanceBy): void {
    this.ms += ((days * 24 + hours) * 60 + minutes) * 60_000 + seconds * 1000;
  }
}

interface AdvanceBy {
  days?: number;
  hours?: number;
  minutes?: number;
  seconds?: number;
}

/** Timestamps are stored and returned as UTC ISO-8601 with milliseconds. */
export const iso = (d: Date): string => d.toISOString();

/** "YYYY-MM-DD" in UTC. */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** The game day: rounds reset at midnight UTC. */
export const gameDay = (clock: Clock): string => isoDate(clock.now());

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
}

export interface Timing {
  answerSeconds: number;
  graceSeconds: number;
}

/** The deadline shown to the player. */
export const deadline = (servedAt: string, t: Timing): Date =>
  new Date(Date.parse(servedAt) + t.answerSeconds * 1000);

/** True once the deadline plus network grace has passed. */
export const isExpired = (servedAt: string, now: Date, t: Timing): boolean =>
  now.getTime() > deadline(servedAt, t).getTime() + t.graceSeconds * 1000;

export const secondsRemaining = (servedAt: string, now: Date, t: Timing): number =>
  Math.max(0, (deadline(servedAt, t).getTime() - now.getTime()) / 1000);
