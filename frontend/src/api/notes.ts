import { apiRequest } from "./client";
import type { NoteColor, NoteItem } from "./types";

export interface NoteInput {
  title?: string;
  body?: string;
  tags?: string[];
  pinned?: boolean;
  color?: NoteColor;
}

function normaliseNote(value: Record<string, unknown>): NoteItem {
  return {
    id: String(value.id),
    title: String(value.title ?? ""),
    body: String(value.body ?? ""),
    tags: Array.isArray(value.tags) ? value.tags.map(String) : [],
    pinned: Boolean(value.pinned),
    color: (value.color as NoteColor) ?? "paper",
    createdAt: Number(value.created_at ?? 0),
    updatedAt: Number(value.updated_at ?? 0),
  };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function fetchNotes(signal?: AbortSignal): Promise<NoteItem[]> {
  const payload = await apiRequest<{ notes: Record<string, unknown>[] }>("/notes", { signal });
  return (payload.notes ?? []).map(normaliseNote);
}

export async function createNote(input: NoteInput = {}): Promise<NoteItem> {
  const payload = await apiRequest<{ note: Record<string, unknown> }>("/notes", {
    method: "POST",
    body: JSON.stringify(input),
    headers: JSON_HEADERS,
  });
  return normaliseNote(payload.note);
}

export async function updateNote(id: string, changes: NoteInput): Promise<NoteItem> {
  const payload = await apiRequest<{ note: Record<string, unknown> }>(
    `/notes/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(changes), headers: JSON_HEADERS },
  );
  return normaliseNote(payload.note);
}

export async function deleteNote(id: string): Promise<void> {
  await apiRequest(`/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
}
