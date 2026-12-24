import { Check, X } from "lucide-react";
import type { TaskItem } from "@/api/types";
import { shortDate, todayISO } from "@/lib/dates";
import { isOverdue } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/** One task line with done toggle, priority bar, due label and delete action. */
export function TaskRow({
  task,
  onToggle,
  onDelete,
}: {
  task: TaskItem;
  onToggle: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
}) {
  const today = todayISO();
  const overdue = isOverdue(task, today);
  const dueLabel = task.dueDate
    ? task.dueDate === today
      ? "Today"
      : shortDate(task.dueDate)
    : null;

  return (
    <div className={cn("task", task.done && "done")}>
      <span className={cn("task-priority", task.priority)} aria-hidden="true" />
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? `Mark ${task.title} as not done` : `Mark ${task.title} as done`}
        onClick={() => onToggle(task)}
        className={cn("task-check", task.done && "done")}
      >
        {task.done ? <Check className="ico sm" strokeWidth={3} /> : null}
      </button>
      <div className="task-title">{task.title}</div>
      <div className="task-meta">
        {task.tag ? <span className="chip">{task.tag}</span> : null}
        {dueLabel ? (
          <span className={cn("task-due", overdue && "overdue")}>{dueLabel}</span>
        ) : null}
        <button
          type="button"
          onClick={() => onDelete(task)}
          aria-label={`Delete task ${task.title}`}
          title="Delete"
          className="del"
        >
          <X className="ico sm" />
        </button>
      </div>
    </div>
  );
}
