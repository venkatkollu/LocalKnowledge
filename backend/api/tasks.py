"""Task endpoints: list, create, update and delete."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from ..auth import Principal, principal
from ..db import db
from ..models import TaskCreate, TaskUpdate
from ..tasks import create_task, delete_task, list_tasks, update_task

router = APIRouter()


@router.get("/api/tasks")
def tasks_list(p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"tasks": list_tasks(connection, p.workspace_id)}


@router.post("/api/tasks", status_code=201)
def task_create(payload: TaskCreate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"task": create_task(connection, p.workspace_id, **payload.model_dump())}


@router.patch("/api/tasks/{task_id}")
def task_update(task_id: str, payload: TaskUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"task": update_task(connection, p.workspace_id, task_id, payload.model_dump(exclude_unset=True))}


@router.delete("/api/tasks/{task_id}", status_code=204)
def task_delete(task_id: str, p: Principal = Depends(principal)) -> None:
    with db() as connection:
        delete_task(connection, p.workspace_id, task_id)
