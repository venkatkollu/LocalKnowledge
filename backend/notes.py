"""Notes: workspace-scoped markdown notes with tags, pin and colors."""
from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from fastapi import HTTPException

from .utils import now_ms

_SORTS = {
    "updated": "updated_at DESC, created_at DESC",
    "created": "created_at DESC",
    "title": "title COLLATE NOCASE ASC",
}


def note_public(row: sqlite3.Row) -> dict[str, Any]:
    try:
        tags = json.loads(row["tags_json"] or "[]")
    except (TypeError, ValueError):
        tags = []
    return {
        "id": row["id"],
        "title": row["title"],
        "body": row["body"],
        "tags": [str(tag) for tag in tags] if isinstance(tags, list) else [],
        "pinned": bool(row["pinned"]),
        "color": row["color"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def get_note(connection: sqlite3.Connection, workspace_id: str, note_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM notes WHERE id=? AND workspace_id=?", (note_id, workspace_id)
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Note not found")
    return row


def list_notes(
    connection: sqlite3.Connection,
    workspace_id: str,
    query: str = "",
    tag: str = "",
    sort: str = "updated",
) -> list[dict[str, Any]]:
    order = _SORTS.get(sort, _SORTS["updated"])
    rows = connection.execute(
        f"SELECT * FROM notes WHERE workspace_id=? ORDER BY {order}", (workspace_id,)
    ).fetchall()
    notes = [note_public(row) for row in rows]
    needle = query.strip().casefold()
    wanted_tag = tag.strip().lstrip("#").casefold()
    if wanted_tag and wanted_tag != "all":
        notes = [n for n in notes if any(t.casefold() == wanted_tag for t in n["tags"])]
    if needle:
        notes = [
            n
            for n in notes
            if needle in n["title"].casefold()
            or needle in n["body"].casefold()
            or any(needle in t.casefold() for t in n["tags"])
        ]
    return notes


def create_note(
    connection: sqlite3.Connection,
    workspace_id: str,
    *,
    title: str = "",
    body: str = "",
    tags: list[str] | None = None,
    pinned: bool = False,
    color: str = "paper",
) -> dict[str, Any]:
    note_id = str(uuid.uuid4())
    timestamp = now_ms()
    connection.execute(
        "INSERT INTO notes(id, workspace_id, title, body, tags_json, pinned, color, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (note_id, workspace_id, title, body, json.dumps(tags or []), int(pinned), color, timestamp, timestamp),
    )
    return note_public(get_note(connection, workspace_id, note_id))


def update_note(
    connection: sqlite3.Connection, workspace_id: str, note_id: str, changes: dict[str, Any]
) -> dict[str, Any]:
    get_note(connection, workspace_id, note_id)
    fields: list[str] = []
    values: list[Any] = []
    if "title" in changes and changes["title"] is not None:
        fields.append("title=?")
        values.append(changes["title"])
    if "body" in changes and changes["body"] is not None:
        fields.append("body=?")
        values.append(changes["body"])
    if "tags" in changes and changes["tags"] is not None:
        fields.append("tags_json=?")
        values.append(json.dumps(changes["tags"]))
    if "pinned" in changes and changes["pinned"] is not None:
        fields.append("pinned=?")
        values.append(int(changes["pinned"]))
    if "color" in changes and changes["color"] is not None:
        fields.append("color=?")
        values.append(changes["color"])
    fields.append("updated_at=?")
    values.append(now_ms())
    values.extend([note_id, workspace_id])
    connection.execute(f"UPDATE notes SET {', '.join(fields)} WHERE id=? AND workspace_id=?", values)
    return note_public(get_note(connection, workspace_id, note_id))


def delete_note(connection: sqlite3.Connection, workspace_id: str, note_id: str) -> None:
    deleted = connection.execute(
        "DELETE FROM notes WHERE id=? AND workspace_id=?", (note_id, workspace_id)
    ).rowcount
    if not deleted:
        raise HTTPException(404, "Note not found")
