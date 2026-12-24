import { useCallback, useEffect, useState } from "react";
import { createTask, deleteTask, fetchTasks, updateTask, type TaskInput } from "@/api/tasks";
import type { TaskItem } from "@/api/types";
import { announceWorkspaceChange } from "@/lib/events";

export function useTasks() {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchTasks(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setTasks(next);
        setError(null);
      })
      .catch((value) => {
        if (!controller.signal.aborted) {
          setError(value instanceof Error ? value.message : "Could not load tasks");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const create = useCallback(async (input: TaskInput & { title: string }): Promise<TaskItem> => {
    const task = await createTask(input);
    setTasks((current) => [task, ...current]);
    announceWorkspaceChange();
    return task;
  }, []);

  const update = useCallback(async (id: string, changes: TaskInput): Promise<TaskItem> => {
    const updated = await updateTask(id, changes);
    setTasks((current) => current.map((task) => (task.id === id ? updated : task)));
    if (changes.done !== undefined) announceWorkspaceChange();
    return updated;
  }, []);

  const remove = useCallback(async (id: string): Promise<void> => {
    await deleteTask(id);
    setTasks((current) => current.filter((task) => task.id !== id));
    announceWorkspaceChange();
  }, []);

  return { tasks, loading, error, create, update, remove };
}
