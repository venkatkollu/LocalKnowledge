import { Flame, X } from "lucide-react";
import type { Habit } from "@/api/types";
import { parseISODate, shortDate } from "@/lib/dates";
import { computeStreak } from "@/lib/streaks";
import { cn } from "@/lib/utils";

/** One habit with a 7-day grid (oldest → today), streak badge and delete. */
export function HabitRow({
  habit,
  days,
  today,
  onToggle,
  onDelete,
}: {
  habit: Habit;
  days: string[];
  today: string;
  onToggle: (habit: Habit, day: string, done: boolean) => void;
  onDelete: (habit: Habit) => void;
}) {
  const streak = computeStreak(new Set(Object.keys(habit.days)), today);
  const initials = habit.name.slice(0, 2).toUpperCase();
  const total = Math.max(habit.total, Object.keys(habit.days).length);

  return (
    <div className="habit">
      <div
        className="habit-tint"
        style={{ backgroundColor: habit.color }}
        aria-hidden="true"
      >
        {initials}
      </div>
      <div className="habit-main">
        <div className="habit-name">{habit.name}</div>
        <div className="habit-meta">
          {total} total · {streak} day streak
        </div>
      </div>
      <div className="habit-days" role="group" aria-label={`Check-ins for ${habit.name}`}>
        {days.map((day) => {
          const done = Boolean(habit.days[day]);
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              aria-pressed={done}
              aria-label={`${habit.name} on ${shortDate(day)}: ${done ? "done" : "not done"}`}
              title={shortDate(day)}
              onClick={() => onToggle(habit, day, !done)}
              className={cn("habit-day", done && "done", isToday && "today")}
            >
              {done ? "✓" : parseISODate(day).getDate()}
            </button>
          );
        })}
      </div>
      <span className="habit-streak" title={`${streak} day streak`}>
        <Flame className="ico sm" />
        {streak || "—"}
      </span>
      <button
        type="button"
        onClick={() => onDelete(habit)}
        aria-label={`Delete habit ${habit.name}`}
        title="Delete"
        className="habit-del"
      >
        <X className="ico sm" />
      </button>
    </div>
  );
}
