import { Check, CircleCheckBig, FileText, ListChecks, Timer } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { updateTask } from "@/api/tasks";
import { AppShell } from "@/components/AppShell";
import { QuickCapture } from "@/components/system/QuickCapture";
import { useWorkspaceSummary } from "@/hooks/use-workspace-summary";
import { todayISO } from "@/lib/dates";
import { announceWorkspaceChange } from "@/lib/events";
import { formatRelative } from "@/lib/format";
import { noteColorValue, wordCount } from "@/lib/notes";

export default function Dashboard() {
  const today = todayISO();
  const summary = useWorkspaceSummary(today);
  const navigate = useNavigate();
  const [busyTask, setBusyTask] = useState<string | null>(null);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const dateLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const data = summary.summary;

  const completeTask = async (id: string) => {
    if (busyTask) return;
    setBusyTask(id);
    try {
      await updateTask(id, { done: true });
      announceWorkspaceChange();
      summary.refresh();
    } catch (error) {
      toast.error("Could not update task", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusyTask(null);
    }
  };

  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="dash-hero">
            <div style={{ flex: 1 }}>
              <div className="dash-greeting">{greeting}</div>
              <div className="dash-date">{dateLabel}</div>
            </div>
          </div>

          <QuickCapture onSaved={summary.refresh} />

          {summary.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Productivity summary unavailable: {summary.error}
            </div>
          ) : null}

          <div className="stat-row">
            <button type="button" className="stat" onClick={() => navigate("/tasks")}>
              <div className="stat-icon a">
                <ListChecks className="ico" />
              </div>
              <div className="stat-label">Tasks today</div>
              <div className="stat-val">
                {data?.tasks.openToday ?? 0}
                <small>open</small>
              </div>
              <div className="stat-note">
                {data?.tasks.doneToday ?? 0} completed
                {(data?.tasks.overdue ?? 0) > 0 ? ` · ${data?.tasks.overdue} overdue` : ""}
              </div>
            </button>
            <button type="button" className="stat" onClick={() => navigate("/focus")}>
              <div className="stat-icon b">
                <Timer className="ico" />
              </div>
              <div className="stat-label">Focus today</div>
              <div className="stat-val">
                {data?.focus.todayMinutes ?? 0}
                <small>min</small>
              </div>
              <div className="stat-note">{data?.focus.todaySessions ?? 0} sessions</div>
            </button>
            <button type="button" className="stat" onClick={() => navigate("/notes")}>
              <div className="stat-icon c">
                <FileText className="ico" />
              </div>
              <div className="stat-label">Notes this week</div>
              <div className="stat-val">{data?.notes.thisWeek ?? 0}</div>
              <div className="stat-note">{data?.notes.total ?? 0} total</div>
            </button>
            <button type="button" className="stat" onClick={() => navigate("/habits")}>
              <div className="stat-icon d">
                <CircleCheckBig className="ico" />
              </div>
              <div className="stat-label">Best streak</div>
              <div className="stat-val">
                {data?.habits.bestStreak ?? 0}
                <small>days</small>
              </div>
              <div className="stat-note">{data?.habits.count ?? 0} habits tracked</div>
            </button>
          </div>

          <div className="dash-grid">
            <div className="card">
              <div className="card-head">
                <span className="card-title">Today's agenda</span>
                <Link to="/tasks" className="card-link">
                  All tasks →
                </Link>
              </div>
              {summary.loading && !data ? (
                <div className="empty-card">Loading agenda…</div>
              ) : data && data.tasks.agenda.length > 0 ? (
                <div className="agenda">
                  {data.tasks.agenda.map((task) => {
                    const overdue = task.dueDate !== null && task.dueDate < today;
                    return (
                      <div key={task.id} className="agenda-row">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={false}
                          aria-label={`Mark ${task.title} as done`}
                          disabled={busyTask === task.id}
                          onClick={() => void completeTask(task.id)}
                          className="agenda-check"
                        >
                          <Check className="ico xs" strokeWidth={3} style={{ opacity: 0 }} />
                        </button>
                        <div className="agenda-title">{task.title}</div>
                        <span className="agenda-meta">
                          {overdue ? "Overdue" : task.tag || ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-card" style={{ padding: "24px 8px" }}>
                  Nothing on your agenda today. Enjoy the calm.
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <span className="card-title">Recent notes</span>
                <Link to="/notes" className="card-link">
                  All notes →
                </Link>
              </div>
              {summary.loading && !data ? (
                <div className="empty-card">Loading notes…</div>
              ) : data && data.notes.recent.length > 0 ? (
                <div className="recent-notes">
                  {data.notes.recent.slice(0, 5).map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="rn-row"
                      onClick={() => navigate(`/notes?open=${encodeURIComponent(note.id)}`)}
                    >
                      <span
                        className="rn-swatch"
                        style={{ backgroundColor: noteColorValue(note.color) }}
                      />
                      <span className="rn-body">
                        <span className="rn-title" style={{ display: "block" }}>
                          {note.title || "Untitled note"}
                        </span>
                        <span className="rn-meta" style={{ display: "block" }}>
                          {formatRelative(note.updatedAt)} · {wordCount(note.body)} words
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="empty-card" style={{ padding: "24px 8px" }}>
                  No notes yet. Use quick capture above to write your first one.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
