import { useCallback, useEffect, useState } from "react";

/**
 * Local, per-browser display preferences. These never leave the device and are
 * deliberately separate from the backend runtime configuration, which is
 * read-only and reported by `/config`.
 */
export interface Preferences {
  /** Passages requested per answer; matches the backend `top_k` bounds. */
  passages: number;
  /** Open the first source excerpt as soon as an answer arrives. */
  expandSources: boolean;
  /** Show the decision badge, latency and source count on each answer. */
  showEvidence: boolean;
}

const STORAGE_KEY = "knowledgeos.preferences.v1";
const CHANGE_EVENT = "knowledgeos:preferences";

export const DEFAULT_PREFERENCES: Preferences = {
  passages: 6,
  expandSources: false,
  showEvidence: true,
};

export const PASSAGE_OPTIONS = [4, 6, 8, 10, 12] as const;

function clampPassages(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PREFERENCES.passages;
  return Math.min(20, Math.max(1, Math.round(value)));
}

export function loadPreferences(): Preferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      passages:
        typeof parsed.passages === "number"
          ? clampPassages(parsed.passages)
          : DEFAULT_PREFERENCES.passages,
      expandSources:
        typeof parsed.expandSources === "boolean"
          ? parsed.expandSources
          : DEFAULT_PREFERENCES.expandSources,
      showEvidence:
        typeof parsed.showEvidence === "boolean"
          ? parsed.showEvidence
          : DEFAULT_PREFERENCES.showEvidence,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function announce() {
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function savePreferences(next: Preferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...next, passages: clampPassages(next.passages) }),
    );
  } catch {
    // Private mode or quota: preferences stay in memory for this session.
  }
  announce();
}

export function resetPreferences(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  announce();
}

/** Read preferences and stay in sync with other tabs and this component tree. */
export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);

  useEffect(() => {
    const sync = () => setPreferences(loadPreferences());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const update = useCallback((patch: Partial<Preferences>) => {
    savePreferences({ ...loadPreferences(), ...patch });
  }, []);

  return { preferences, update };
}
