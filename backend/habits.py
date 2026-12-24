"""Habits: daily check-ins and streaks, stored as one row per completed day."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import HTTPException

from .streaks import streak_for
from .utils import now_ms


def habit_public(row: sqlite3.Row, days: dict[str, bool]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "color": row["color"],
        "days": days,
        "total": len(days),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_habit(connection: sqlite3.Connection, workspace_id: str, habit_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM habits WHERE id=? AND workspace_id=?", (habit_id, workspace_id)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Habit not found")
    return row


def list_habits(connection: sqlite3.Connection, workspace_id: str) -> list[dict[str, Any]]:
    habits = connection.execute(
        "SELECT * FROM habits WHERE workspace_id=? ORDER BY created_at ASC", (workspace_id,)
    ).fetchall()
    day_rows = connection.execute(
        "SELECT habit_id, day FROM habit_days WHERE workspace_id=? AND done=1", (workspace_id,)
    ).fetchall()
    by_habit: dict[str, dict[str, bool]] = {}
    for row in day_rows:
        by_habit.setdefault(row["habit_id"], {})[row["day"]] = True
    return [habit_public(habit, by_habit.get(habit["id"], {})) for habit in habits]


def create_habit(
    connection: sqlite3.Connection, workspace_id: str, *, name: str, color: str = "#E6EEE7"
) -> dict[str, Any]:
    habit_id = str(uuid.uuid4())
    timestamp = now_ms()
    connection.execute(
        "INSERT INTO habits(id, workspace_id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (habit_id, workspace_id, name.strip(), color, timestamp, timestamp),
    )
    return habit_public(get_habit(connection, workspace_id, habit_id), {})


def update_habit(
    connection: sqlite3.Connection, workspace_id: str, habit_id: str, changes: dict[str, Any]
) -> dict[str, Any]:
    get_habit(connection, workspace_id, habit_id)
    fields: list[str] = []
    values: list[Any] = []
    if "name" in changes and changes["name"] is not None:
        fields.append("name=?")
        values.append(changes["name"].strip())
    if "color" in changes and changes["color"] is not None:
        fields.append("color=?")
        values.append(changes["color"])
    fields.append("updated_at=?")
    values.append(now_ms())
    values.extend([habit_id, workspace_id])
    connection.execute(f"UPDATE habits SET {', '.join(fields)} WHERE id=? AND workspace_id=?", values)
    days = {
        row["day"]: True
        for row in connection.execute(
            "SELECT day FROM habit_days WHERE habit_id=? AND workspace_id=? AND done=1",
            (habit_id, workspace_id),
        ).fetchall()
    }
    return habit_public(get_habit(connection, workspace_id, habit_id), days)


def delete_habit(connection: sqlite3.Connection, workspace_id: str, habit_id: str) -> None:
    get_habit(connection, workspace_id, habit_id)
    connection.execute(
        "DELETE FROM habit_days WHERE habit_id=? AND workspace_id=?", (habit_id, workspace_id)
    )
    connection.execute("DELETE FROM habits WHERE id=? AND workspace_id=?", (habit_id, workspace_id))


def set_habit_day(
    connection: sqlite3.Connection, workspace_id: str, habit_id: str, day: str, done: bool
) -> dict[str, Any]:
    get_habit(connection, workspace_id, habit_id)
    if done:
        connection.execute(
            "INSERT INTO habit_days(habit_id, workspace_id, day, done) VALUES (?, ?, ?, 1) "
            "ON CONFLICT(habit_id, day) DO UPDATE SET done=1, workspace_id=excluded.workspace_id",
            (habit_id, workspace_id, day),
        )
    else:
        connection.execute(
            "DELETE FROM habit_days WHERE habit_id=? AND workspace_id=? AND day=?",
            (habit_id, workspace_id, day),
        )
    connection.execute("UPDATE habits SET updated_at=? WHERE id=? AND workspace_id=?", (now_ms(), habit_id, workspace_id))
    days = {
        row["day"]: True
        for row in connection.execute(
            "SELECT day FROM habit_days WHERE habit_id=? AND workspace_id=? AND done=1",
            (habit_id, workspace_id),
        ).fetchall()
    }
    return habit_public(get_habit(connection, workspace_id, habit_id), days)


def habit_stats(connection: sqlite3.Connection, workspace_id: str, day: str) -> dict[str, Any]:
    habits = list_habits(connection, workspace_id)
    best = max((streak_for(set(h["days"]), day) for h in habits), default=0)
    return {
        "count": len(habits),
        "done_today": sum(1 for h in habits if h["days"].get(day)),
        "best_streak": best,
    }
