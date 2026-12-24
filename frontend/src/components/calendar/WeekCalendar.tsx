import type { FocusSession, TaskItem } from "@/api/types";
import { parseISODate, weekDays } from "@/lib/dates";
import { modeLabel } from "@/lib/focus";
import { cn } from "@/lib/utils";

const DOW_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** One week, Monday → Sunday, with due tasks and completed focus sessions. */
export function WeekCalendar({
  weekStart,
  today,
  tasks,
  sessions,
}: {
  weekStart: string;
  today: string;
  tasks: TaskItem[];
  sessions: FocusSession[];
}) {
  const days = weekDays(weekStart);

  return (
    <div className="cal-grid">
      {DOW_ORDER.map((day) => (
        <div key={day} className="cal-dow">
          {day}
        </div>
      ))}
      {days.map((day) => {
        const dayTasks = tasks.filter((task) => task.dueDate === day);
        const daySessions = sessions.filter((session) => session.day === day);
        const shownTasks = dayTasks.slice(0, 2);
        const shownSessions = daySessions.slice(0, 2);
        const hidden =
          Math.max(0, dayTasks.length - 2) + Math.max(0, daySessions.length - 2);
        return (
          <div key={day} className={cn("cal-day", day === today && "today")}>
            <div className="cal-day-num">{parseISODate(day).getDate()}</div>
            {shownTasks.map((task) => (
              <div key={task.id} className="cal-event task-event" title={task.title}>
                {task.title}
              </div>
            ))}
            {shownSessions.map((session) => (
              <div key={session.id} className="cal-event focus-event">
                {`${session.minutes}m ${modeLabel(session.mode).toLowerCase()}`}
              </div>
            ))}
            {hidden > 0 ? <div className="cal-event more">+{hidden} more</div> : null}
          </div>
        );
      })}
    </div>
  );
}
