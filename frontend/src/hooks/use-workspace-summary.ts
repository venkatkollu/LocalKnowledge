import { useCallback, useEffect, useState } from "react";
import { fetchWorkspaceSummary } from "@/api/summary";
import type { WorkspaceSummary } from "@/api/types";

export function useWorkspaceSummary(day: string) {
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchWorkspaceSummary(day, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setSummary(next);
        setError(null);
      })
      .catch((value) => {
        if (!controller.signal.aborted) {
          setError(value instanceof Error ? value.message : "Could not load workspace summary");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [day, nonce]);

  return { summary, loading, error, refresh };
}
