"""One-call workspace summary for the dashboard."""
from __future__ import annotations

from typing import Any

from .db import db
from .focus import focus_stats
from .habits import habit_stats
from .notes import list_notes
from .tasks import task_stats
from .utils import now_ms


def workspace_summary(workspace_id: str, day: str) -> dict[str, Any]:
    with db() as connection:
        notes = list_notes(connection, workspace_id)
        tasks = task_stats(connection, workspace_id, day)
        focus = focus_stats(connection, workspace_id, day)
        habits = habit_stats(connection, workspace_id, day)
    week_start = now_ms() - 7 * 24 * 60 * 60 * 1000
    return {
        "day": day,
        "notes": {
            "total": len(notes),
            "pinned": sum(1 for note in notes if note["pinned"]),
            "this_week": sum(1 for note in notes if note["updated_at"] >= week_start),
            "recent": notes[:5],
        },
        "tasks": tasks,
        "focus": focus,
        "habits": habits,
    }
