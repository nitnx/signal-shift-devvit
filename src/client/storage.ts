import type { LeaderboardEntry } from '../shared/api';

/** Safe localStorage wrapper (webviews / SSR / privacy modes may throw). */
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore quota / privacy errors */
  }
}

export interface DailyProgress {
  taps: number[];
  done: boolean;
}

export interface StreakRecord {
  count: number;
  last: string | null;
}

export const dailyKey = (date: string) => `signalshift:daily:${date}`;
export const STREAK_KEY = 'signalshift:streak';
export const localBoardKey = (date: string) => `signalshift:lb:${date}`;

export function localLeaderboard(date: string): LeaderboardEntry[] {
  return load<LeaderboardEntry[]>(localBoardKey(date), []);
}
