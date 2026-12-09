import { addDays } from "./clock";

export interface StreakState {
  current_streak: number;
  best_streak: number;
  /** "YYYY-MM-DD" */
  last_daily_date: string | null;
}

/**
 * The streak after a daily play (counts_for_streak) finishes, or null when it doesn't change.
 * Only today's daily ever calls this; archive, pack and unlimited plays never do.
 */
export function applyDailyFinish(stats: StreakState, roundDate: string): StreakState | null {
  const last = stats.last_daily_date;
  if (last !== null && last >= roundDate) return null; // already counted this day (or a later one)
  const current = last !== null && last === addDays(roundDate, -1) ? stats.current_streak + 1 : 1;
  return { current_streak: current, best_streak: Math.max(stats.best_streak, current), last_daily_date: roundDate };
}

/** A streak survives until the end of the day after the last daily played. */
export function displayedStreak(stats: StreakState, today: string): number {
  const last = stats.last_daily_date;
  if (last === null || last < addDays(today, -1)) return 0;
  return stats.current_streak;
}
