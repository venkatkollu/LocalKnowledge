import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { FilterChip } from "@/components/system/FilterChip";
import { TaskComposer } from "@/components/tasks/TaskComposer";
import { TaskRow } from "@/components/tasks/TaskRow";
import { useTasks } from "@/hooks/use-tasks";
import { todayISO } from "@/lib/dates";
import { filterTasks, groupTasks, TASK_FILTERS, type TaskFilter } from "@/lib/tasks";

export default function TasksPage() {
  const tasks = useTasks();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<TaskFilter>("today");
  const today = todayISO();

  const counts = useMemo(
    () =>
      Object.fromEntries(
        TASK_FILTERS.map((item) => [item.key, filterTasks(tasks.tasks, item.key, today).length]),
      ) as Record<TaskFilter, number>,
    [tasks.tasks, today],
  );

  const groups = useMemo(
    () => groupTasks(filterTasks(tasks.tasks, filter, today), filter, today),
    [tasks.tasks, filter, today],
  );

  const openCount = tasks.tasks.filter((task) => !task.done).length;
  const doneCount = tasks.tasks.length - openCount;

  const toggle = (task: (typeof tasks.tasks)[number]) => {
    void tasks.update(task.id, { done: !task.done }).catch((error) => {
      toast.error("Could not update task", {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  const remove = (task: (typeof tasks.tasks)[number]) => {
    void tasks.remove(task.id).catch((error) => {
      toast.error("Could not delete task", {
        description: error instanceof Error ? error.message : undefined,
      });
    });
  };

  return (
    <AppShell>
      {() => (
        <div className="page">
          <div className="page-head">
            <div>
              <h1 className="page-title">Tasks</h1>
              <div className="page-sub">
                {openCount} open · {doneCount} done
              </div>
            </div>
          </div>

          {tasks.error ? (
            <div className="callout warn" style={{ marginBottom: 14 }}>
              Tasks unavailable: {tasks.error}
            </div>
          ) : null}

          <TaskComposer
            autoFocus={params.get("new") === "1"}
            onCreate={async (input) => {
              try {
                await tasks.create(input);
                toast("Task added");
              } catch (error) {
                toast.error("Could not add task", {
                  description: error instanceof Error ? error.message : undefined,
                });
                throw error;
              }
            }}
          />

          <div className="filters">
            {TASK_FILTERS.map((item) => (
              <FilterChip
                key={item.key}
                active={filter === item.key}
                onClick={() => setFilter(item.key)}
                count={counts[item.key]}
              >
                {item.label}
              </FilterChip>
            ))}
          </div>

          {tasks.loading && tasks.tasks.length === 0 ? (
            <div className="empty-card">Loading tasks…</div>
          ) : groups.length === 0 ? (
            <div className="empty-card">
              {tasks.tasks.length === 0
                ? "No tasks yet. Add one above."
                : "No tasks in this view."}
            </div>
          ) : (
            groups.map((group) => (
              <section key={group.key} aria-label={group.title} className="task-group">
                <div className="task-group-title">
                  {group.title}
                  <span className="n">{group.items.length}</span>
                </div>
                <div className="tlist">
                  {group.items.map((task) => (
                    <TaskRow key={task.id} task={task} onToggle={toggle} onDelete={remove} />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </AppShell>
  );
}
