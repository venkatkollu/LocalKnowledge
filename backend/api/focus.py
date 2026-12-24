"""Focus session endpoints: list, log and delete."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from ..auth import Principal, principal
from ..db import db
from ..focus import create_session, delete_session, list_sessions
from ..models import FocusSessionCreate

router = APIRouter()


@router.get("/api/focus/sessions")
def sessions_list(p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"sessions": list_sessions(connection, p.workspace_id)}


@router.post("/api/focus/sessions", status_code=201)
def session_create(payload: FocusSessionCreate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"session": create_session(connection, p.workspace_id, **payload.model_dump())}


@router.delete("/api/focus/sessions/{session_id}", status_code=204)
def session_delete(session_id: str, p: Principal = Depends(principal)) -> None:
    with db() as connection:
        delete_session(connection, p.workspace_id, session_id)
