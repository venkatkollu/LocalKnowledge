"""Folder (notebook) endpoints: create, rename, move documents, overview."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import Principal, principal
from ..db import db
from ..documents import row_document
from ..folders import (
    folder_document_ids,
    folder_public,
    generate_overview,
    get_folder,
    invalidate_folder_overview,
    list_folders,
)
from ..models import FolderCreate, FolderDocumentsUpdate, FolderUpdate
from ..utils import now_ms

router = APIRouter()


def _clean_name(value: str | None) -> str:
    name = " ".join((value or "").split()).strip()
    if not name:
        raise HTTPException(400, "Folder name is required")
    if len(name) > 80:
        raise HTTPException(400, "Folder name must be at most 80 characters")
    return name


def _ensure_unique_name(connection: sqlite3.Connection, workspace_id: str, name: str, exclude_id: str | None = None) -> None:
    query = "SELECT id FROM folders WHERE workspace_id=? AND name=? COLLATE NOCASE"
    params: list[Any] = [workspace_id, name]
    if exclude_id:
        query += " AND id<>?"
        params.append(exclude_id)
    if connection.execute(query, params).fetchone() is not None:
        raise HTTPException(409, f"A folder named '{name}' already exists")


@router.get("/api/folders")
def folders_list(p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        return {"folders": list_folders(connection, p.workspace_id)}


@router.post("/api/folders", status_code=201)
def folder_create(payload: FolderCreate, p: Principal = Depends(principal)) -> dict[str, Any]:
    name = _clean_name(payload.name)
    timestamp = now_ms()
    folder_id = str(uuid.uuid4())
    with db() as connection:
        _ensure_unique_name(connection, p.workspace_id, name)
        connection.execute(
            "INSERT INTO folders(id, workspace_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (folder_id, p.workspace_id, name, (payload.description or "").strip() or None, timestamp, timestamp),
        )
        row = get_folder(connection, p.workspace_id, folder_id)
    return {"folder": folder_public(row)}


@router.get("/api/folders/{folder_id}")
def folder_detail(folder_id: str, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        row = get_folder(connection, p.workspace_id, folder_id)
        documents = connection.execute(
            "SELECT d.*, (SELECT COUNT(*) FROM chunks c WHERE c.document_id=d.id AND c.superseded=0) AS chunks "
            "FROM documents d WHERE d.workspace_id=? AND d.folder_id=? AND d.deleted_at IS NULL "
            "ORDER BY d.updated_at DESC",
            (p.workspace_id, folder_id),
        ).fetchall()
        payload = folder_public(row, len(documents), sum(item["chunks"] for item in documents))
    return {
        "folder": payload,
        "documents": [row_document(item) | {"chunks": item["chunks"], "total_chunks": item["chunks"]} for item in documents],
    }


@router.patch("/api/folders/{folder_id}")
def folder_update(folder_id: str, payload: FolderUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    updates: list[str] = []
    params: list[Any] = []
    with db() as connection:
        get_folder(connection, p.workspace_id, folder_id)
        if payload.name is not None:
            name = _clean_name(payload.name)
            _ensure_unique_name(connection, p.workspace_id, name, exclude_id=folder_id)
            updates.append("name=?")
            params.append(name)
            connection.execute(
                "UPDATE folders SET overview=NULL, overview_updated_at=NULL WHERE id=? AND workspace_id=?",
                (folder_id, p.workspace_id),
            )
        if "description" in payload.model_fields_set:
            updates.append("description=?")
            params.append((payload.description or "").strip() or None)
        if updates:
            updates.append("updated_at=?")
            params.extend([now_ms(), folder_id, p.workspace_id])
            connection.execute(
                f"UPDATE folders SET {', '.join(updates)} WHERE id=? AND workspace_id=?",
                params,
            )
        row = get_folder(connection, p.workspace_id, folder_id)
        counts = connection.execute(
            "SELECT COUNT(*) AS documents, COALESCE(SUM((SELECT COUNT(*) FROM chunks c WHERE c.document_id=d.id AND c.superseded=0)), 0) AS chunks "
            "FROM documents d WHERE d.workspace_id=? AND d.folder_id=? AND d.deleted_at IS NULL",
            (p.workspace_id, folder_id),
        ).fetchone()
    return {"folder": folder_public(row, counts["documents"], counts["chunks"])}


@router.delete("/api/folders/{folder_id}")
def folder_delete(folder_id: str, p: Principal = Depends(principal)) -> dict[str, Any]:
    with db() as connection:
        row = get_folder(connection, p.workspace_id, folder_id)
        moved = connection.execute(
            "UPDATE documents SET folder_id=NULL, updated_at=? WHERE workspace_id=? AND folder_id=? AND deleted_at IS NULL",
            (now_ms(), p.workspace_id, folder_id),
        ).rowcount
        connection.execute("DELETE FROM folders WHERE id=? AND workspace_id=?", (folder_id, p.workspace_id))
        connection.execute("DELETE FROM cache_entries WHERE workspace_id=?", (p.workspace_id,))
    return {"accepted": True, "folder_id": folder_id, "unfiled_documents": moved}


@router.post("/api/folders/{folder_id}/documents")
def folder_add_documents(folder_id: str, payload: FolderDocumentsUpdate, p: Principal = Depends(principal)) -> dict[str, Any]:
    moved = 0
    timestamp = now_ms()
    with db() as connection:
        get_folder(connection, p.workspace_id, folder_id)
        previous_folders: list[str | None] = []
        for document_id in dict.fromkeys(payload.document_ids):
            exists = connection.execute(
                "SELECT id, folder_id FROM documents WHERE id=? AND workspace_id=? AND deleted_at IS NULL",
                (document_id, p.workspace_id),
            ).fetchone()
            if exists is None:
                raise HTTPException(404, f"Document {document_id} not found in this workspace")
            previous_folders.append(exists["folder_id"])
        for document_id in dict.fromkeys(payload.document_ids):
            moved += connection.execute(
                "UPDATE documents SET folder_id=?, updated_at=? WHERE id=? AND workspace_id=?",
                (folder_id, timestamp, document_id, p.workspace_id),
            ).rowcount
        invalidate_folder_overview(connection, p.workspace_id, folder_id, *previous_folders)
        connection.execute("UPDATE folders SET updated_at=? WHERE id=?", (timestamp, folder_id))
        connection.execute("DELETE FROM cache_entries WHERE workspace_id=?", (p.workspace_id,))
    return {"accepted": True, "folder_id": folder_id, "moved": moved, "document_ids": folder_document_ids_after(p, folder_id)}


def folder_document_ids_after(p: Principal, folder_id: str) -> list[str]:
    with db() as connection:
        return folder_document_ids(connection, p.workspace_id, folder_id)


@router.delete("/api/folders/{folder_id}/documents/{document_id}")
def folder_remove_document(folder_id: str, document_id: str, p: Principal = Depends(principal)) -> dict[str, Any]:
    timestamp = now_ms()
    with db() as connection:
        get_folder(connection, p.workspace_id, folder_id)
        updated = connection.execute(
            "UPDATE documents SET folder_id=NULL, updated_at=? WHERE id=? AND workspace_id=? AND folder_id=?",
            (timestamp, document_id, p.workspace_id, folder_id),
        ).rowcount
        if not updated:
            raise HTTPException(404, "Document is not in this folder")
        invalidate_folder_overview(connection, p.workspace_id, folder_id)
        connection.execute("UPDATE folders SET updated_at=? WHERE id=?", (timestamp, folder_id))
        connection.execute("DELETE FROM cache_entries WHERE workspace_id=?", (p.workspace_id,))
    return {"accepted": True, "folder_id": folder_id, "document_id": document_id}


@router.get("/api/folders/{folder_id}/overview")
def folder_overview(
    folder_id: str,
    refresh: bool = Query(default=False),
    p: Principal = Depends(principal),
) -> dict[str, Any]:
    return generate_overview(p.workspace_id, folder_id=folder_id, refresh=refresh)


@router.post("/api/folders/{folder_id}/overview")
def folder_overview_refresh(folder_id: str, p: Principal = Depends(principal)) -> dict[str, Any]:
    return generate_overview(p.workspace_id, folder_id=folder_id, refresh=True)


@router.get("/api/overview")
def workspace_overview(
    folder_id: str | None = Query(default=None),
    refresh: bool = Query(default=False),
    p: Principal = Depends(principal),
) -> dict[str, Any]:
    return generate_overview(p.workspace_id, folder_id=folder_id, refresh=refresh)
