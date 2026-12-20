"""Read-only graph projection of the workspace catalog.

The graph view needs the whole document/version skeleton plus one document's
chunks at a time. Loading every chunk for every document would be both slow and
unreadable, so chunks are opt-in through ``document_id`` and capped.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import Principal, principal
from ..db import db
from ..graphrag import graph_stats, rebuild_workspace_graph

router = APIRouter()


def _version(row: Any) -> dict[str, Any]:
    return {
        "version": row["version"],
        "chunks": row["chunks"],
        "created_at": row["created_at"],
        "current": bool(row["current"]),
        "reused": row["reused"],
        "newly_embedded": row["newly_embedded"],
        "note": row["note"],
    }


def _chunk(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "document_id": row["document_id"],
        "version": row["version"],
        "ordinal": row["ordinal"],
        "chunk_type": row["chunk_type"] or "text",
        "page_number": row["page_number"],
        "section": row["section"],
        "symbol": row["symbol"],
        "line_start": row["line_start"],
        "line_end": row["line_end"],
        "tokens": row["tokens"],
        "excerpt": row["excerpt"],
    }


@router.get("/api/graph")
def workspace_graph(
    document_id: str | None = Query(default=None),
    chunk_limit: int = Query(default=200, ge=1, le=500),
    p: Principal = Depends(principal),
) -> dict[str, Any]:
    with db() as connection:
        workspace = connection.execute(
            "SELECT id, name, created_at FROM workspaces WHERE id=?",
            (p.workspace_id,),
        ).fetchone()
        document_rows = connection.execute(
            "SELECT d.id, d.filename, d.path, d.extension, d.language, d.size_bytes, "
            "d.status, d.version, d.updated_at, d.indexed_at, d.pages, "
            "(SELECT COUNT(*) FROM chunks c WHERE c.document_id=d.id AND c.superseded=0) AS chunks "
            "FROM documents d WHERE d.workspace_id=? AND d.deleted_at IS NULL "
            "ORDER BY d.filename COLLATE NOCASE",
            (p.workspace_id,),
        ).fetchall()
        version_rows = connection.execute(
            "SELECT v.document_id, v.version, v.chunks, v.created_at, v.current, "
            "v.reused, v.newly_embedded, v.note FROM document_versions v "
            "JOIN documents d ON d.id=v.document_id "
            "WHERE v.workspace_id=? AND d.deleted_at IS NULL "
            "ORDER BY v.document_id, v.version DESC",
            (p.workspace_id,),
        ).fetchall()

        chunk_total = 0
        chunk_rows: list[Any] = []
        if document_id is not None:
            if not any(row["id"] == document_id for row in document_rows):
                raise HTTPException(404, "Document not found")
            chunk_total = connection.execute(
                "SELECT COUNT(*) FROM chunks WHERE workspace_id=? AND document_id=? "
                "AND superseded=0",
                (p.workspace_id, document_id),
            ).fetchone()[0]
            chunk_rows = connection.execute(
                "SELECT id, document_id, version, ordinal, chunk_type, page_number, "
                "section, symbol, line_start, line_end, tokens, "
                "substr(text, 1, 220) AS excerpt "
                "FROM chunks WHERE workspace_id=? AND document_id=? AND superseded=0 "
                "ORDER BY version DESC, ordinal LIMIT ?",
                (p.workspace_id, document_id, chunk_limit),
            ).fetchall()

        totals = connection.execute(
            "SELECT (SELECT COUNT(*) FROM documents d WHERE d.workspace_id=? AND d.deleted_at IS NULL), "
            "(SELECT COUNT(*) FROM chunks c WHERE c.workspace_id=? AND c.superseded=0), "
            "(SELECT COUNT(*) FROM document_versions v JOIN documents d ON d.id=v.document_id "
            "WHERE v.workspace_id=? AND d.deleted_at IS NULL)",
            (p.workspace_id, p.workspace_id, p.workspace_id),
        ).fetchone()

    versions_by_document: dict[str, list[dict[str, Any]]] = {}
    for row in version_rows:
        versions_by_document.setdefault(row["document_id"], []).append(_version(row))

    documents = [
        {
            "id": row["id"],
            "document_id": row["id"],
            "filename": row["filename"],
            "path": row["path"],
            "extension": row["extension"],
            "language": row["language"],
            "size_bytes": row["size_bytes"],
            "status": row["status"],
            "version": row["version"],
            "pages": row["pages"],
            "updated_at": row["updated_at"],
            "indexed_at": row["indexed_at"],
            "chunks": row["chunks"],
            "versions": versions_by_document.get(row["id"], []),
        }
        for row in document_rows
    ]

    return {
        "workspace": {
            "id": workspace["id"] if workspace else p.workspace_id,
            "name": workspace["name"] if workspace else p.workspace_id,
            "created_at": workspace["created_at"] if workspace else None,
            "documents": totals[0],
            "chunks": totals[1],
            "versions": totals[2],
        },
        "documents": documents,
        "chunks": [_chunk(row) for row in chunk_rows],
        "chunk_total": chunk_total,
        "chunk_limit": chunk_limit,
    }


@router.get("/api/graphrag/stats")
def graphrag_stats(p: Principal = Depends(principal)) -> dict[str, Any]:
    """Entity/relation counts and the most mentioned entities."""
    with db() as connection:
        return graph_stats(connection, p.workspace_id)


@router.post("/api/graphrag/rebuild")
def graphrag_rebuild(p: Principal = Depends(principal)) -> dict[str, Any]:
    """Rebuild the entity graph for the workspace from active chunks."""
    with db() as connection:
        stats = rebuild_workspace_graph(connection, p.workspace_id)
        # Cached answers depended on the previous graph state.
        connection.execute("DELETE FROM cache_entries WHERE workspace_id=?", (p.workspace_id,))
    return {"ok": True, **stats}
