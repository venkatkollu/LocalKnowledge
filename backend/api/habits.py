"""Habit endpoints: list, create, update, delete and daily check-ins."""
from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from ..auth import Principal, principal
from ..db import db
from ..habits import create_habit, delete_habit, list_habits, set_habit_day, update_habit
from ..models import HabitCreate, HabitDayUpdate, HabitUpdate

router = APIRouter()


@router.get("/api/habits")
def habits_list(p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"habits": list_habits(connection, p.workspace_id)}


@router.post("/api/habits", status_code=201)
def habit_create(payload: HabitCreate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"habit": create_habit(connection, p.workspace_id, **payload.model_dump())}


@router.patch("/api/habits/{habit_id}")
def habit_update(habit_id: str, payload: HabitUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"habit": update_habit(connection, p.workspace_id, habit_id, payload.model_dump(exclude_unset=True))}


@router.delete("/api/habits/{habit_id}", status_code=204)
def habit_delete(habit_id: str, p: Principal = Depends(principal)) -> None:
    with db() as connection:
        delete_habit(connection, p.workspace_id, habit_id)


@router.put("/api/habits/{habit_id}/days/{day}")
def habit_day(habit_id: str, day: str, payload: HabitDayUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    try:
        date.fromisoformat(day)
    except ValueError as exc:
        raise HTTPException(400, "day must be YYYY-MM-DD") from exc
    with db() as connection:
        return {"habit": set_habit_day(connection, p.workspace_id, habit_id, day, payload.done)}
