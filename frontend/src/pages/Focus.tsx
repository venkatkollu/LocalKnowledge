import { Trash2 } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { FocusTimer } from "@/components/focus/FocusTimer";
import { useFocusSessions } from "@/hooks/use-focus-sessions";
import { todayISO } from "@/lib/dates";
import { focusStats, modeLabel } from "@/lib/focus";
import { cn } from "@/lib/utils";

export default function FocusPage() {
  const focus = useFocusSessions();
  const [params] = useSearchParams();
  const today = todayISO();
  const stats = focusStats(focus.sessions, today);
  const todaySessions = focus.sessions
    .filter((session) => session.day === today)
    .sort((a, b) => b.endedAt - a.endedAt);

  const remove = (id: string) => {
    void focus.remove(id).catch((error) => {
      toast.error("Could not delete session", {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Focus timer</h1>
              <div className="page-sub">Deep work · Pomodoro</div>
            </div>
          </div>

          {focus.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Focus history unavailable: {focus.error}
            </div>
          ) : null}

          <div className="focus-wrap">
            <FocusTimer
              autoStart={params.get("start") === "1"}
              stats={stats}
              onComplete={async (mode, minutes) => {
                await focus.log({ mode, minutes, ended_at: Date.now(), day: today });
                toast(
                  mode === "focus"
                    ? `Focus session complete · ${minutes} min logged`
                    : "Break complete",
                );
              }}
            />

            <div className="card">
              <div className="card-head">
                <span className="card-title">Today's sessions</span>
                <span className="card-note">{todaySessions.length} entries</span>
              </div>
              {focus.loading && focus.sessions.length === 0 ? (
                <div className="empty-card" style={{ padding: "24px 8px" }}>
                  Loading sessions…
                </div>
              ) : todaySessions.length === 0 ? (
                <div className="empty-card" style={{ padding: "24px 8px" }}>
                  No sessions yet today.
                </div>
              ) : (
                <div className="focus-log">
                  {todaySessions.map((session) => (
                    <div key={session.id} className="fl-row">
                      <span
                        className={cn("fl-dot", session.mode !== "focus" && "break")}
                        aria-hidden="true"
                      />
                      <span className="fl-text">
                        {modeLabel(session.mode)} · {session.minutes} min
                      </span>
                      <span className="fl-time">
                        {new Date(session.endedAt).toLocaleTimeString("en-US", {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </span>
                      <button
                        type="button"
                        className="fl-del"
                        onClick={() => remove(session.id)}
                        aria-label="Delete focus session"
                        title="Delete"
                      >
                        <Trash2 className="ico sm" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
