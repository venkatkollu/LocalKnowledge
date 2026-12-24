import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { WeekCalendar } from "@/components/calendar/WeekCalendar";
import { useFocusSessions } from "@/hooks/use-focus-sessions";
import { useTasks } from "@/hooks/use-tasks";
import { addDays, parseISODate, todayISO, weekStartISO } from "@/lib/dates";

export default function CalendarPage() {
  const tasks = useTasks();
  const focus = useFocusSessions();
  const today = todayISO();
  const [weekStart, setWeekStart] = useState(() => weekStartISO(today));
  const loading =
    (tasks.loading && tasks.tasks.length === 0) ||
    (focus.loading && focus.sessions.length === 0);
  const label = parseISODate(addDays(weekStart, 3)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Calendar</h1>
              <div className="page-sub">Tasks and focus sessions</div>
            </div>
          </div>

          {tasks.error || focus.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Calendar data unavailable: {tasks.error ?? focus.error}
            </div>
          ) : null}

          <div className="cal-head">
            <div className="cal-month">{label}</div>
            <div className="cal-nav">
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => setWeekStart((current) => addDays(current, -7))}
                aria-label="Previous week"
              >
                <ChevronLeft className="ico" />
              </button>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setWeekStart(weekStartISO(today))}
              >
                Today
              </button>
              <button
                type="button"
                className="icon-btn sm"
                onClick={() => setWeekStart((current) => addDays(current, 7))}
                aria-label="Next week"
              >
                <ChevronRight className="ico" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="empty-card">Loading calendar…</div>
          ) : (
            <WeekCalendar
              weekStart={weekStart}
              today={today}
              tasks={tasks.tasks}
              sessions={focus.sessions}
            />
          )}
        </div>
      )}
    </AppShell>
  );
}
