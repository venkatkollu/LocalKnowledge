"""Notes endpoints: list, create, update and delete."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, Query

from ..auth import Principal, principal
from ..db import db
from ..models import NoteCreate, NoteUpdate
from ..notes import create_note, delete_note, list_notes, update_note

router = APIRouter()


@router.get("/api/notes")
def notes_list(
    q: str = Query(default="", max_length=200),
    tag: str = Query(default="", max_length=80),
    sort: Literal["updated", "created", "title"] = Query(default="updated"),
    p: Principal = Depends(principal),
) -> dict[str, Any]:
    with db() as connection:
        return {"notes": list_notes(connection, p.workspace_id, q, tag, sort)}


@router.post("/api/notes", status_code=201)
def note_create(payload: NoteCreate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"note": create_note(connection, p.workspace_id, **payload.model_dump())}


@router.patch("/api/notes/{note_id}")
def note_update(note_id: str, payload: NoteUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"note": update_note(connection, p.workspace_id, note_id, payload.model_dump(exclude_unset=True))}


@router.delete("/api/notes/{note_id}", status_code=204)
def note_delete(note_id: str, p: Principal = Depends(principal)) -> None:
    with db() as connection:
        delete_note(connection, p.workspace_id, note_id)
