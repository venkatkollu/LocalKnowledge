"""Tasks: workspace-scoped to-dos with due dates, priority and tags."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import HTTPException

from .utils import now_ms


def task_public(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "done": bool(row["done"]),
        "due_date": row["due_date"],
        "priority": row["priority"],
        "tag": row["tag"] or "",
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_task(connection: sqlite3.Connection, workspace_id: str, task_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM tasks WHERE id=? AND workspace_id=?", (task_id, workspace_id)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Task not found")
    return row


def list_tasks(connection: sqlite3.Connection, workspace_id: str) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT * FROM tasks WHERE workspace_id=? ORDER BY done ASC, "
        "CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC, created_at DESC",
        (workspace_id,),
    ).fetchall()
    return [task_public(row) for row in rows]


def create_task(
    connection: sqlite3.Connection,
    workspace_id: str,
    *,
    title: str,
    done: bool = False,
    due_date: str | None = None,
    priority: str = "med",
    tag: str = "",
) -> dict[str, Any]:
    task_id = str(uuid.uuid4())
    timestamp = now_ms()
    connection.execute(
        "INSERT INTO tasks(id, workspace_id, title, done, due_date, priority, tag, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (task_id, workspace_id, title.strip(), int(done), due_date, priority, tag.strip(), timestamp, timestamp),
    )
    return task_public(get_task(connection, workspace_id, task_id))


def update_task(
    connection: sqlite3.Connection, workspace_id: str, task_id: str, changes: dict[str, Any]
) -> dict[str, Any]:
    get_task(connection, workspace_id, task_id)
    fields: list[str] = []
    values: list[Any] = []
    if "title" in changes and changes["title"] is not None:
        fields.append("title=?")
        values.append(changes["title"].strip())
    if "done" in changes and changes["done"] is not None:
        fields.append("done=?")
        values.append(int(changes["done"]))
    if "due_date" in changes:
        fields.append("due_date=?")
        values.append(changes["due_date"])
    if "priority" in changes and changes["priority"] is not None:
        fields.append("priority=?")
        values.append(changes["priority"])
    if "tag" in changes and changes["tag"] is not None:
        fields.append("tag=?")
        values.append(changes["tag"].strip())
    fields.append("updated_at=?")
    values.append(now_ms())
    values.extend([task_id, workspace_id])
    connection.execute(f"UPDATE tasks SET {', '.join(fields)} WHERE id=? AND workspace_id=?", values)
    return task_public(get_task(connection, workspace_id, task_id))


def delete_task(connection: sqlite3.Connection, workspace_id: str, task_id: str) -> None:
    deleted = connection.execute(
        "DELETE FROM tasks WHERE id=? AND workspace_id=?", (task_id, workspace_id)
    ).rowcount
    if not deleted:
        raise HTTPException(404, "Task not found")


def task_stats(connection: sqlite3.Connection, workspace_id: str, day: str) -> dict[str, Any]:
    """Counts for one local day plus the short agenda list for the dashboard."""
    rows = connection.execute(
        "SELECT * FROM tasks WHERE workspace_id=? ORDER BY done ASC, "
        "CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date ASC, created_at DESC",
        (workspace_id,),
    ).fetchall()
    tasks = [task_public(row) for row in rows]
    open_today = [t for t in tasks if not t["done"] and t["due_date"] == day]
    overdue = [t for t in tasks if not t["done"] and t["due_date"] is not None and t["due_date"] < day]
    done_today = [t for t in tasks if t["done"] and t["due_date"] == day]
    agenda = (overdue + open_today)[:6]
    return {
        "open_today": len(open_today),
        "overdue": len(overdue),
        "done_today": len(done_today),
        "agenda": agenda,
    }
