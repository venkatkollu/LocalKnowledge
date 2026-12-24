import { addDays } from "./dates";

/**
 * Count consecutive completed days ending today.
 * If today is not completed yet, count from yesterday so the running day
 * does not break an existing streak.
 */
export function computeStreak(days: ReadonlySet<string>, today: string): number {
  let cursor = days.has(today) ? today : addDays(today, -1);
  let count = 0;
  while (days.has(cursor)) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}
