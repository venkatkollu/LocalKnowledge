import { apiRequest } from "./client";
import type { Habit } from "./types";

function normaliseHabit(value: Record<string, unknown>): Habit {
  const rawDays = (value.days ?? {}) as Record<string, unknown>;
  const days: Record<string, boolean> = {};
  for (const [day, done] of Object.entries(rawDays)) {
    if (done) days[day] = true;
  }
  return {
    id: String(value.id),
    name: String(value.name ?? ""),
    color: String(value.color ?? "#E6EEE7"),
    days,
    total: Number(value.total ?? Object.keys(days).length),
    createdAt: Number(value.created_at ?? 0),
    updatedAt: Number(value.updated_at ?? 0),
  };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function fetchHabits(signal?: AbortSignal): Promise<Habit[]> {
  const payload = await apiRequest<{ habits: Record<string, unknown>[] }>("/habits", { signal });
  return (payload.habits ?? []).map(normaliseHabit);
}

export async function createHabit(name: string, color: string): Promise<Habit> {
  const payload = await apiRequest<{ habit: Record<string, unknown> }>("/habits", {
    method: "POST",
    body: JSON.stringify({ name, color }),
    headers: JSON_HEADERS,
  });
  return normaliseHabit(payload.habit);
}

export async function deleteHabit(id: string): Promise<void> {
  await apiRequest(`/habits/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function setHabitDay(id: string, day: string, done: boolean): Promise<Habit> {
  const payload = await apiRequest<{ habit: Record<string, unknown> }>(
    `/habits/${encodeURIComponent(id)}/days/${encodeURIComponent(day)}`,
    { method: "PUT", body: JSON.stringify({ done }), headers: JSON_HEADERS },
  );
  return normaliseHabit(payload.habit);
}
