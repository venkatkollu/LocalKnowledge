import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Habit } from "@/api/types";
import { AppShell } from "@/components/AppShell";
import { HabitRow } from "@/components/habits/HabitRow";
import { ConfirmModal } from "@/components/system/Modal";
import { useHabits } from "@/hooks/use-habits";
import { recentDays, todayISO } from "@/lib/dates";

const HABIT_COLORS = ["#F5E8E3", "#E6EEE7", "#EAE7F3", "#F3ECDD", "#E3EDF2", "#F2E5EA"];

export default function HabitsPage() {
  const habits = useHabits();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Habit | null>(null);
  const today = todayISO();
  const days = recentDays(today, 7);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      const color = HABIT_COLORS[habits.habits.length % HABIT_COLORS.length];
      await habits.create(clean, color);
      setName("");
      toast("Habit added");
    } catch (error) {
      toast.error("Could not add habit", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const toggle = (habit: Habit, day: string, done: boolean) => {
    void habits.toggleDay(habit.id, day, done).catch((error) => {
      toast.error("Could not save check-in", {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  const remove = (habit: Habit) => {
    void habits
      .remove(habit.id)
      .then(() => toast("Habit deleted"))
      .catch((error) => {
        toast.error("Could not delete habit", {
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
              <h1 className="page-title">Habits</h1>
              <div className="page-sub">Small actions, daily</div>
            </div>
          </div>

          {habits.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Habits unavailable: {habits.error}
            </div>
          ) : null}

          {habits.loading && habits.habits.length === 0 ? (
            <div className="empty-card">Loading habits…</div>
          ) : habits.habits.length === 0 ? (
            <div className="empty-card">
              No habits yet. Add one below to start a streak.
            </div>
          ) : (
            <div className="habit-list">
              {habits.habits.map((habit) => (
                <HabitRow
                  key={habit.id}
                  habit={habit}
                  days={days}
                  today={today}
                  onToggle={toggle}
                  onDelete={setDeleting}
                />
              ))}
            </div>
          )}

          <form className="habit-add" onSubmit={submit}>
            <Plus className="ico" />
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Add a habit, e.g. Read 20 pages"
              aria-label="New habit"
            />
          </form>

          {deleting ? (
            <ConfirmModal
              title="Delete habit?"
              text={
                <>
                  <strong>{deleting.name}</strong> and its check-in history will be removed.
                </>
              }
              onClose={() => setDeleting(null)}
              onConfirm={() => remove(deleting)}
            />
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
