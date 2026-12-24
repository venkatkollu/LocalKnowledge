import { useCallback, useEffect, useState } from "react";
import {
  createFocusSession,
  deleteFocusSession,
  fetchFocusSessions,
  type FocusSessionInput,
} from "@/api/focus";
import type { FocusSession } from "@/api/types";

export function useFocusSessions() {
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchFocusSessions(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setSessions(next);
        setError(null);
      })
      .catch((value) => {
        if (!controller.signal.aborted) {
          setError(value instanceof Error ? value.message : "Could not load focus sessions");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const log = useCallback(async (input: FocusSessionInput): Promise<FocusSession> => {
    const session = await createFocusSession(input);
    setSessions((current) => [session, ...current]);
    return session;
  }, []);

  const remove = useCallback(async (id: string): Promise<void> => {
    await deleteFocusSession(id);
    setSessions((current) => current.filter((session) => session.id !== id));
  }, []);

  return { sessions, loading, error, log, remove };
}
