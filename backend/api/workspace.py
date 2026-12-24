"""Dashboard summary endpoint for notes, tasks, focus and habits."""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import Principal, principal
from ..workspace import workspace_summary

router = APIRouter()


@router.get("/api/workspace/summary")
def summary(
    day: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    p: Principal = Depends(principal),
) -> dict[str, Any]:
    if day is None:
        day = datetime.now(timezone.utc).date().isoformat()
    else:
        try:
            date.fromisoformat(day)
        except ValueError as exc:
            raise HTTPException(400, "day must be YYYY-MM-DD") from exc
    return workspace_summary(p.workspace_id, day)
