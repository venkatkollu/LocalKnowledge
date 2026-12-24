import { apiRequest } from "./client";
import type { TaskItem, TaskPriority } from "./types";

export interface TaskInput {
  title?: string;
  done?: boolean;
  due_date?: string | null;
  priority?: TaskPriority;
  tag?: string;
}

function normaliseTask(value: Record<string, unknown>): TaskItem {
  return {
    id: String(value.id),
    title: String(value.title ?? ""),
    done: Boolean(value.done),
    dueDate: typeof value.due_date === "string" ? value.due_date : null,
    priority: (value.priority as TaskPriority) ?? "med",
    tag: String(value.tag ?? ""),
    createdAt: Number(value.created_at ?? 0),
    updatedAt: Number(value.updated_at ?? 0),
  };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function fetchTasks(signal?: AbortSignal): Promise<TaskItem[]> {
  const payload = await apiRequest<{ tasks: Record<string, unknown>[] }>("/tasks", { signal });
  return (payload.tasks ?? []).map(normaliseTask);
}

export async function createTask(input: TaskInput & { title: string }): Promise<TaskItem> {
  const payload = await apiRequest<{ task: Record<string, unknown> }>("/tasks", {
    method: "POST",
    body: JSON.stringify(input),
    headers: JSON_HEADERS,
  });
  return normaliseTask(payload.task);
}

export async function updateTask(id: string, changes: TaskInput): Promise<TaskItem> {
  const payload = await apiRequest<{ task: Record<string, unknown> }>(
    `/tasks/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(changes), headers: JSON_HEADERS },
  );
  return normaliseTask(payload.task);
}

export async function deleteTask(id: string): Promise<void> {
  await apiRequest(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
}
