import { Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { TaskPriority } from "@/api/types";
import { todayISO } from "@/lib/dates";

/** Inline task form: title, optional due date and priority. */
export function TaskComposer({
  onCreate,
  autoFocus = false,
}: {
  onCreate: (input: { title: string; due_date: string | null; priority: TaskPriority }) => Promise<unknown>;
  autoFocus?: boolean;
}) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("med");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = title.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await onCreate({ title: clean, due_date: due || todayISO(), priority });
      setTitle("");
      setDue("");
      setPriority("med");
      inputRef.current?.focus();
    } catch {
      // Keep the typed title so the user can retry after a failed request.
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="task-add" onSubmit={submit}>
      <Plus className="ico" />
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Add a task and press Enter…"
        aria-label="New task title"
      />
      <input
        type="date"
        className="date"
        value={due}
        onChange={(event) => setDue(event.target.value)}
        aria-label="Due date"
      />
      <select
        className="ctl"
        value={priority}
        onChange={(event) => setPriority(event.target.value as TaskPriority)}
        aria-label="Priority"
      >
        <option value="med">Medium</option>
        <option value="high">High</option>
        <option value="low">Low</option>
      </select>
    </form>
  );
}
