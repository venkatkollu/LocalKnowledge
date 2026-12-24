import type { TaskItem, TaskPriority } from "@/api/types";
import { dayName, shortDate } from "./dates";

export type TaskFilter = "today" | "upcoming" | "all" | "done";

export const TASK_FILTERS: { key: TaskFilter; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "upcoming", label: "Upcoming" },
  { key: "all", label: "All" },
  { key: "done", label: "Done" },
];

export function isOverdue(task: TaskItem, today: string): boolean {
  return !task.done && task.dueDate !== null && task.dueDate < today;
}

export function filterTasks(tasks: TaskItem[], filter: TaskFilter, today: string): TaskItem[] {
  if (filter === "today") {
    return tasks.filter((task) => !task.done && task.dueDate !== null && task.dueDate <= today);
  }
  if (filter === "upcoming") {
    return tasks.filter((task) => !task.done && task.dueDate !== null && task.dueDate > today);
  }
  if (filter === "all") return tasks.filter((task) => !task.done);
  return tasks.filter((task) => task.done);
}

export interface TaskGroup {
  key: string;
  title: string;
  items: TaskItem[];
}

function dueTitle(due: string, today: string): string {
  if (due === today) return "Today";
  if (due < today) return "Overdue";
  return `${shortDate(due)} · ${dayName(due)}`;
}

export function groupTasks(tasks: TaskItem[], filter: TaskFilter, today: string): TaskGroup[] {
  if (filter !== "all" && filter !== "upcoming") {
    if (tasks.length === 0) return [];
    return [{ key: filter, title: filter === "today" ? "Today" : "Completed", items: tasks }];
  }
  const groups = new Map<string, TaskItem[]>();
  for (const task of tasks) {
    const key = task.dueDate ?? "someday";
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === "someday") return 1;
      if (b === "someday") return -1;
      return a.localeCompare(b);
    })
    .map(([key, items]) => ({
      key,
      title: key === "someday" ? "Someday" : dueTitle(key, today),
      items,
    }));
}

export const PRIORITY_BAR: Record<TaskPriority, string> = {
  high: "bg-[var(--term-bad)]",
  med: "bg-[var(--term-warn)]",
  low: "bg-border",
};
