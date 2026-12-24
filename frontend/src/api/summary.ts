import { apiRequest } from "./client";
import type { NoteItem, TaskItem, WorkspaceSummary } from "./types";

function normaliseNote(value: Record<string, unknown>): NoteItem {
  return {
    id: String(value.id),
    title: String(value.title ?? ""),
    body: String(value.body ?? ""),
    tags: Array.isArray(value.tags) ? value.tags.map(String) : [],
    pinned: Boolean(value.pinned),
    color: (value.color as NoteItem["color"]) ?? "paper",
    createdAt: Number(value.created_at ?? 0),
    updatedAt: Number(value.updated_at ?? 0),
  };
}

function normaliseTask(value: Record<string, unknown>): TaskItem {
  return {
    id: String(value.id),
    title: String(value.title ?? ""),
    done: Boolean(value.done),
    dueDate: typeof value.due_date === "string" ? value.due_date : null,
    priority: (value.priority as TaskItem["priority"]) ?? "med",
    tag: String(value.tag ?? ""),
    createdAt: Number(value.created_at ?? 0),
    updatedAt: Number(value.updated_at ?? 0),
  };
}

export async function fetchWorkspaceSummary(day: string, signal?: AbortSignal): Promise<WorkspaceSummary> {
  const payload = await apiRequest<Record<string, unknown>>(
    `/workspace/summary?day=${encodeURIComponent(day)}`,
    { signal },
  );
  const notes = (payload.notes ?? {}) as Record<string, unknown>;
  const tasks = (payload.tasks ?? {}) as Record<string, unknown>;
  const focus = (payload.focus ?? {}) as Record<string, unknown>;
  const habits = (payload.habits ?? {}) as Record<string, unknown>;
  return {
    day: String(payload.day ?? day),
    notes: {
      total: Number(notes.total ?? 0),
      pinned: Number(notes.pinned ?? 0),
      thisWeek: Number(notes.this_week ?? 0),
      recent: Array.isArray(notes.recent)
        ? notes.recent.map((item) => normaliseNote(item as Record<string, unknown>))
        : [],
    },
    tasks: {
      openToday: Number(tasks.open_today ?? 0),
      overdue: Number(tasks.overdue ?? 0),
      doneToday: Number(tasks.done_today ?? 0),
      agenda: Array.isArray(tasks.agenda)
        ? tasks.agenda.map((item) => normaliseTask(item as Record<string, unknown>))
        : [],
    },
    focus: {
      todayMinutes: Number(focus.today_minutes ?? 0),
      todaySessions: Number(focus.today_sessions ?? 0),
      totalSessions: Number(focus.total_sessions ?? 0),
      streak: Number(focus.streak ?? 0),
    },
    habits: {
      count: Number(habits.count ?? 0),
      doneToday: Number(habits.done_today ?? 0),
      bestStreak: Number(habits.best_streak ?? 0),
    },
  };
}
