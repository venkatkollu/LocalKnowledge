import { useCallback, useEffect, useState } from "react";
import { createHabit, deleteHabit, fetchHabits, setHabitDay } from "@/api/habits";
import type { Habit } from "@/api/types";

export function useHabits() {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchHabits(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setHabits(next);
        setError(null);
      })
      .catch((value) => {
        if (!controller.signal.aborted) {
          setError(value instanceof Error ? value.message : "Could not load habits");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const create = useCallback(async (name: string, color: string): Promise<Habit> => {
    const habit = await createHabit(name, color);
    setHabits((current) => [...current, habit]);
    return habit;
  }, []);

  const toggleDay = useCallback(async (id: string, day: string, done: boolean): Promise<void> => {
    const updated = await setHabitDay(id, day, done);
    setHabits((current) => current.map((habit) => (habit.id === id ? updated : habit)));
  }, []);

  const remove = useCallback(async (id: string): Promise<void> => {
    await deleteHabit(id);
    setHabits((current) => current.filter((habit) => habit.id !== id));
  }, []);

  return { habits, loading, error, create, toggleDay, remove };
}
