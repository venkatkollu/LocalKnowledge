import type { FocusMode, FocusSession } from "@/api/types";
import { computeStreak } from "./streaks";

export const FOCUS_MODES: { key: FocusMode; label: string; short: string; seconds: number }[] = [
  { key: "focus", label: "Focus 25", short: "Focus", seconds: 25 * 60 },
  { key: "short", label: "Short 5", short: "Short break", seconds: 5 * 60 },
  { key: "long", label: "Long 15", short: "Long break", seconds: 15 * 60 },
];

export function modeLabel(mode: FocusMode): string {
  return FOCUS_MODES.find((item) => item.key === mode)?.short ?? "Focus";
}

export function modeMinutes(mode: FocusMode): number {
  return Math.round((FOCUS_MODES.find((item) => item.key === mode)?.seconds ?? 1500) / 60);
}

export function focusStats(sessions: FocusSession[], today: string) {
  const focusSessions = sessions.filter((session) => session.mode === "focus");
  const todaySessions = focusSessions.filter((session) => session.day === today);
  const focusDays = new Set(focusSessions.map((session) => session.day));
  return {
    todayMinutes: todaySessions.reduce((sum, session) => sum + session.minutes, 0),
    todaySessions: todaySessions.length,
    streak: computeStreak(focusDays, today),
  };
}

export function sessionsOnDay(sessions: FocusSession[], day: string): FocusSession[] {
  return sessions.filter((session) => session.day === day);
}
