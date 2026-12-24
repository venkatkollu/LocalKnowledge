import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { createNote } from "@/api/notes";
import { createTask } from "@/api/tasks";
import { todayISO } from "@/lib/dates";
import { announceWorkspaceChange } from "@/lib/events";

const TASK_PREFIX = /^(\/t|todo:)\s*/i;

/** One-line capture: plain text saves a note, `/t` or `todo:` saves a task for today. */
export function QuickCapture({ onSaved }: { onSaved?: () => void }) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      if (TASK_PREFIX.test(text)) {
        await createTask({ title: text.replace(TASK_PREFIX, ""), due_date: todayISO(), priority: "med" });
        toast("Task added");
      } else {
        await createNote({ title: text.slice(0, 60), body: text });
        toast("Note saved");
      }
      setValue("");
      announceWorkspaceChange();
      onSaved?.();
    } catch (error) {
      toast.error("Could not save", {
        description: error instanceof Error ? error.message : "Request failed",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="quick-capture" onSubmit={submit}>
      <Plus className="ico" />
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Quick capture — type a note or a task…"
        aria-label="Quick capture"
      />
      <span className="hint">
        <kbd>↵</kbd> to save
      </span>
    </form>
  );
}
