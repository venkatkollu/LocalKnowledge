import { apiRequest } from "./client";
import type { FocusMode, FocusSession } from "./types";

export interface FocusSessionInput {
  mode: FocusMode;
  minutes: number;
  ended_at?: number;
  day?: string;
}

function normaliseSession(value: Record<string, unknown>): FocusSession {
  return {
    id: String(value.id),
    mode: (value.mode as FocusMode) ?? "focus",
    minutes: Number(value.minutes ?? 0),
    endedAt: Number(value.ended_at ?? 0),
    day: String(value.day ?? ""),
  };
}

export async function fetchFocusSessions(signal?: AbortSignal): Promise<FocusSession[]> {
  const payload = await apiRequest<{ sessions: Record<string, unknown>[] }>("/focus/sessions", {
    signal,
  });
  return (payload.sessions ?? []).map(normaliseSession);
}

export async function createFocusSession(input: FocusSessionInput): Promise<FocusSession> {
  const payload = await apiRequest<{ session: Record<string, unknown> }>("/focus/sessions", {
    method: "POST",
    body: JSON.stringify(input),
    headers: { "Content-Type": "application/json" },
  });
  return normaliseSession(payload.session);
}

export async function deleteFocusSession(id: string): Promise<void> {
  await apiRequest(`/focus/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
}
