"""Focus timer sessions: logged pomodoro blocks and daily streak stats."""
from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException

from .streaks import streak_for
from .utils import now_ms


def session_public(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "mode": row["mode"],
        "minutes": row["minutes"],
        "ended_at": row["ended_at"],
        "day": row["day"],
    }


def _day_of(timestamp_ms: int) -> str:
    return datetime.fromtimestamp(timestamp_ms / 1000, tz=timezone.utc).date().isoformat()


def list_sessions(connection: sqlite3.Connection, workspace_id: str) -> list[dict[str, Any]]:
    rows = connection.execute(
        "SELECT * FROM focus_sessions WHERE workspace_id=? ORDER BY ended_at DESC LIMIT 2000",
        (workspace_id,),
    ).fetchall()
    return [session_public(row) for row in rows]


def create_session(
    connection: sqlite3.Connection,
    workspace_id: str,
    *,
    mode: str,
    minutes: int,
    ended_at: int | None = None,
    day: str | None = None,
) -> dict[str, Any]:
    session_id = str(uuid.uuid4())
    ended = ended_at if ended_at is not None else now_ms()
    local_day = day or _day_of(ended)
    connection.execute(
        "INSERT INTO focus_sessions(id, workspace_id, mode, minutes, ended_at, day, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (session_id, workspace_id, mode, minutes, ended, local_day, now_ms()),
    )
    row = connection.execute(
        "SELECT * FROM focus_sessions WHERE id=? AND workspace_id=?", (session_id, workspace_id)
    ).fetchone()
    return session_public(row)


def delete_session(connection: sqlite3.Connection, workspace_id: str, session_id: str) -> None:
    deleted = connection.execute(
        "DELETE FROM focus_sessions WHERE id=? AND workspace_id=?", (session_id, workspace_id)
    ).rowcount
    if not deleted:
        raise HTTPException(404, "Focus session not found")


def focus_stats(connection: sqlite3.Connection, workspace_id: str, day: str) -> dict[str, Any]:
    rows = connection.execute(
        "SELECT mode, minutes, day FROM focus_sessions WHERE workspace_id=?", (workspace_id,)
    ).fetchall()
    today_focus = [row for row in rows if row["day"] == day and row["mode"] == "focus"]
    focus_days = {row["day"] for row in rows if row["mode"] == "focus"}
    return {
        "today_minutes": sum(int(row["minutes"]) for row in today_focus),
        "today_sessions": len(today_focus),
        "total_sessions": len(rows),
        "streak": streak_for(focus_days, day),
    }
