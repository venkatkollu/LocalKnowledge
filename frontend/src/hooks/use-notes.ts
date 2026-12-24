import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { createNote, deleteNote, fetchNotes, updateNote, type NoteInput } from "@/api/notes";
import type { NoteItem } from "@/api/types";
import { announceWorkspaceChange } from "@/lib/events";

export function useNotes() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchNotes(controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setNotes(next);
        setError(null);
      })
      .catch((value) => {
        if (!controller.signal.aborted) {
          setError(value instanceof Error ? value.message : "Could not load notes");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [nonce]);

  const create = useCallback(async (input: NoteInput = {}): Promise<NoteItem> => {
    const note = await createNote(input);
    setNotes((current) => [note, ...current]);
    announceWorkspaceChange();
    return note;
  }, []);

  const update = useCallback(async (id: string, changes: NoteInput): Promise<NoteItem> => {
    const updated = await updateNote(id, changes);
    setNotes((current) => current.map((note) => (note.id === id ? updated : note)));
    return updated;
  }, []);

  const remove = useCallback(async (id: string): Promise<void> => {
    await deleteNote(id);
    setNotes((current) => current.filter((note) => note.id !== id));
    announceWorkspaceChange();
    toast("Note deleted");
  }, []);

  return { notes, loading, error, refresh, create, update, remove };
}
