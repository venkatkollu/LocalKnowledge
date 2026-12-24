"""Hybrid lexical/dense retrieval over the workspace chunk catalog."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
from collections import OrderedDict
from datetime import datetime
from typing import Any

from .fastcore import cosine_json
from .metadata_extract import metadata_label
from .utils import fts_query, query_terms


# Chunk columns needed by retrieval results. embedding_json is left out on
# purpose: it is large and only the dense pass needs it.
_CHUNK_COLUMNS = (
    "c.id, c.workspace_id, c.document_id, c.version, c.ordinal, c.text, "
    "c.line_start, c.line_end, c.section, c.symbol, c.chunk_type, c.page_number, "
    "c.start_offset, c.end_offset, c.tokens, c.superseded"
)
_DOC_COLUMNS = (
    "d.filename, d.path, d.version AS document_version, "
    "d.subject, d.semester, d.exam_year, d.exam_type"
)

# Parsed dense matrices keyed by database, workspace and scope. The database
# revision counter is bumped by triggers on every relevant write, so a stale
# entry is rebuilt at once.
_DENSE_CACHE: "OrderedDict[tuple, tuple[int, tuple[str, ...], list]]" = OrderedDict()
_DENSE_CACHE_LOCK = threading.Lock()
_DENSE_CACHE_MAX = 8


def database_identity(connection: sqlite3.Connection) -> str:
    try:
        row = connection.execute("PRAGMA database_list").fetchone()
        return str(row[2] or "") if row is not None else ""
    except sqlite3.Error:
        return ""


def retrieval_revision(connection: sqlite3.Connection) -> int:
    try:
        row = connection.execute(
            "SELECT revision FROM data_revisions WHERE name='retrieval'"
        ).fetchone()
        return int(row[0]) if row is not None else 0
    except (sqlite3.OperationalError, TypeError, ValueError):
        return 0


def _build_dense_buckets(np: Any, rows: list[Any]) -> list[tuple[int, Any, Any]]:
    groups: dict[int, tuple[list[int], list[Any]]] = {}
    for position, row in enumerate(rows):
        blob = None
        raw = None
        try:
            blob = row["embedding_blob"]
        except (IndexError, KeyError):
            blob = None
        vector = None
        if blob:
            try:
                array = np.frombuffer(blob, dtype="<f4")
                if array.size:
                    vector = array
            except (TypeError, ValueError):
                vector = None
        if vector is None:
            try:
                raw = row["embedding_json"]
            except (IndexError, KeyError):
                raw = None
            if raw and raw != "[]":
                try:
                    parsed = json.loads(raw)
                except (TypeError, ValueError, json.JSONDecodeError):
                    parsed = None
                if isinstance(parsed, list) and parsed:
                    vector = np.asarray(parsed, dtype=np.float32)
        if vector is None or len(vector) == 0:
            continue
        bucket = groups.setdefault(int(len(vector)), ([], []))
        bucket[0].append(position)
        bucket[1].append(vector)
    buckets: list[tuple[int, Any, Any]] = []
    for dimension, (positions, vectors) in groups.items():
        matrix = np.vstack(vectors).astype(np.float32, copy=False)
        norms = np.linalg.norm(matrix, axis=1)
        nonzero = norms > 0.0
        matrix[nonzero] /= norms[nonzero, None]
        matrix[~nonzero] = 0.0
        buckets.append((dimension, np.asarray(positions, dtype=np.int64), matrix))
    return buckets


def _score_dense_buckets(
    np: Any, query: list[float], ids: tuple[str, ...], buckets: list
) -> dict[str, float]:
    scores = np.zeros(len(ids), dtype=np.float32)
    query_array = np.asarray(query, dtype=np.float32)
    norm = float(np.linalg.norm(query_array))
    if norm > 0.0 and query_array.size:
        unit = query_array / norm
        for dimension, positions, matrix in buckets:
            if dimension == query_array.size:
                scores[positions] = matrix @ unit
    return {chunk_id: float(scores[index]) for index, chunk_id in enumerate(ids)}


def _dense_scores(
    connection: sqlite3.Connection,
    query: list[float],
    dense_sql: str,
    dense_params: list[Any],
    cache_key: tuple,
) -> dict[str, float]:
    """Cosine scores for every chunk in scope, using a cached parsed matrix."""
    revision = retrieval_revision(connection)
    entry = None
    with _DENSE_CACHE_LOCK:
        cached = _DENSE_CACHE.get(cache_key)
        if cached is not None and cached[0] == revision:
            _DENSE_CACHE.move_to_end(cache_key)
            entry = cached
    try:
        import numpy as np
    except Exception:
        np = None
    if entry is not None and np is not None:
        return _score_dense_buckets(np, query, entry[1], entry[2])

    rows = connection.execute(dense_sql, dense_params).fetchall()
    if not rows:
        return {}
    if np is None:
        embedding_jsons: list[str] = []
        for row in rows:
            try:
                raw = row["embedding_json"]
            except (IndexError, KeyError):
                raw = None
            if not raw:
                try:
                    blob = row["embedding_blob"]
                except (IndexError, KeyError):
                    blob = None
                if blob:
                    import array as _array
                    values = _array.array("f")
                    values.frombytes(blob)
                    raw = json.dumps(list(values))
                else:
                    raw = "[]"
            embedding_jsons.append(raw or "[]")
        return {
            row["id"]: float(score)
            for row, score in zip(rows, cosine_json(query, embedding_jsons))
        }
    ids = tuple(row["id"] for row in rows)
    buckets = _build_dense_buckets(np, rows)
    with _DENSE_CACHE_LOCK:
        _DENSE_CACHE[cache_key] = (revision, ids, buckets)
        _DENSE_CACHE.move_to_end(cache_key)
        while len(_DENSE_CACHE) > _DENSE_CACHE_MAX:
            _DENSE_CACHE.popitem(last=False)
    return _score_dense_buckets(np, query, ids, buckets)


_TOKEN_PATTERN = re.compile(r"[a-z0-9_]+")
_TOKEN_CACHE: "OrderedDict[str, frozenset[str]]" = OrderedDict()
_TOKEN_CACHE_LOCK = threading.Lock()
_TOKEN_CACHE_MAX = 12000


def _chunk_tokens(chunk_id: str, text: str) -> frozenset[str]:
    with _TOKEN_CACHE_LOCK:
        cached = _TOKEN_CACHE.get(chunk_id)
        if cached is not None:
            _TOKEN_CACHE.move_to_end(chunk_id)
            return cached
    tokens = frozenset(_TOKEN_PATTERN.findall((text or "").lower()))
    with _TOKEN_CACHE_LOCK:
        _TOKEN_CACHE[chunk_id] = tokens
        while len(_TOKEN_CACHE) > _TOKEN_CACHE_MAX:
            _TOKEN_CACHE.popitem(last=False)
    return tokens


def _lexical_overlaps(terms: list[str], candidate_ids: list[str], by_id: dict[str, Any]) -> list[float]:
    wanted = [term.lower() for term in terms]
    if not wanted:
        return [0.0] * len(candidate_ids)
    total = len(wanted)
    overlaps: list[float] = []
    for chunk_id in candidate_ids:
        tokens = _chunk_tokens(chunk_id, by_id[chunk_id]["text"] or "")
        overlaps.append(sum(1 for term in wanted if term in tokens) / total)
    return overlaps


def _epoch_ms(value: Any) -> int | None:
    if isinstance(value, (int, float)):
        return int(value)
    try:
        return int(datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None



def document_filter_clauses(
    filters: dict[str, Any],
    document_alias: str = "d",
    chunk_alias: str = "fc",
) -> tuple[list[str], list[Any]]:
    """Translate catalog filters into SQL so they constrain the candidate set
    before ranking instead of filtering results afterwards."""
    clauses: list[str] = []
    params: list[Any] = []
    filename = filters.get("filename")
    if filename:
        clauses.append(f"{document_alias}.filename=? COLLATE NOCASE")
        params.append(str(filename).strip())
    filenames = filters.get("filenames")
    if isinstance(filenames, str):
        filenames = [filenames]
    if isinstance(filenames, (list, tuple, set)):
        names = [str(name).strip() for name in filenames if str(name).strip()]
        if names:
            placeholders = ",".join("?" * len(names))
            clauses.append(f"{document_alias}.filename COLLATE NOCASE IN ({placeholders})")
            params.extend(names)
    file_type = filters.get("file_type") or filters.get("extension")
    if file_type:
        clauses.append(f"{document_alias}.extension=?")
        params.append(str(file_type).lower().lstrip("."))
    folder_id = filters.get("folder_id")
    if folder_id:
        clauses.append(f"{document_alias}.folder_id=?")
        params.append(str(folder_id))
    subject = filters.get("subject")
    if subject:
        clauses.append(f"{document_alias}.subject LIKE ? COLLATE NOCASE")
        params.append(f"%{str(subject).strip()}%")
    semester = filters.get("semester")
    if semester:
        clauses.append(f"{document_alias}.semester LIKE ? COLLATE NOCASE")
        params.append(f"%{str(semester).strip()}%")
    exam_type = filters.get("exam_type")
    if exam_type:
        clauses.append(f"{document_alias}.exam_type LIKE ? COLLATE NOCASE")
        params.append(f"%{str(exam_type).strip()}%")
    exam_year = filters.get("exam_year") or filters.get("year")
    if exam_year is not None:
        try:
            clauses.append(f"{document_alias}.exam_year=?")
            params.append(int(exam_year))
        except (TypeError, ValueError):
            pass
    for key, operator in (("min_pages", ">="), ("max_pages", "<=")):
        if filters.get(key) is None:
            continue
        try:
            threshold = int(filters[key])
        except (TypeError, ValueError):
            continue
        clauses.append(f"{document_alias}.pages IS NOT NULL AND {document_alias}.pages {operator} ?")
        params.append(threshold)
    for key, operator in (("uploaded_after", ">="), ("uploaded_before", "<=")):
        if filters.get(key) is None:
            continue
        timestamp = _epoch_ms(filters[key])
        if timestamp is None:
            continue
        clauses.append(
            f"COALESCE({document_alias}.uploaded_at, {document_alias}.updated_at) {operator} ?"
        )
        params.append(timestamp)
    for key, chunk_type in (("has_tables", "table"), ("has_figures", "figure")):
        if not filters.get(key):
            continue
        clauses.append(
            f"EXISTS (SELECT 1 FROM chunks {chunk_alias} "
            f"WHERE {chunk_alias}.document_id={document_alias}.id "
            f"AND {chunk_alias}.superseded=0 AND {chunk_alias}.chunk_type='{chunk_type}')"
        )
    return clauses, params



def retrieve(
    connection: sqlite3.Connection,
    workspace_id: str,
    question: str,
    top_k: int,
    embedding: list[float],
    document_id: str | None = None,
    document_ids: list[str] | None = None,
    filters: dict[str, Any] | None = None,
    index_id: str | None = None,
    use_dense: bool = True,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    scope_clauses: list[str] = []
    scope_params: list[Any] = []

    if document_id:
        scope_clauses.append("c.document_id=?")
        scope_params.append(document_id)
    if document_ids:
        placeholders = ",".join("?" * len(document_ids))
        scope_clauses.append(f"c.document_id IN ({placeholders})")
        scope_params.extend(document_ids)
    if filters:
        filter_clauses, filter_params = document_filter_clauses(filters, "d", "fc")
        scope_clauses.extend(filter_clauses)
        scope_params.extend(filter_params)

    scope_sql = (" AND " + " AND ".join(scope_clauses)) if scope_clauses else ""
    index_join = (
        " JOIN index_chunks ic ON ic.chunk_id=c.id AND ic.index_id=?"
        if index_id
        else ""
    )
    dense_join = (
        " JOIN index_chunks ic ON ic.chunk_id=c.id AND ic.index_id=?"
        " LEFT JOIN index_chunk_embeddings ice ON ice.index_id=ic.index_id AND ice.chunk_id=c.id"
        if index_id
        else ""
    )
    if index_id:
        dense_blob = (
            "CASE WHEN ice.embedding_blob IS NOT NULL THEN ice.embedding_blob "
            "WHEN ice.embedding_json IS NULL THEN c.embedding_blob END"
        )
        dense_json = (
            "CASE WHEN ice.embedding_blob IS NULL AND ice.embedding_json IS NOT NULL "
            "THEN ice.embedding_json WHEN ice.embedding_json IS NULL AND c.embedding_blob IS NULL "
            "THEN c.embedding_json END"
        )
    else:
        dense_blob = "c.embedding_blob"
        dense_json = "CASE WHEN c.embedding_blob IS NULL THEN c.embedding_json END"

    lexical_rows: list[sqlite3.Row] = []
    try:
        lexical_sql = (
            f"SELECT {_CHUNK_COLUMNS}, {_DOC_COLUMNS}, bm25(chunks_fts) AS rank "
            "FROM chunks_fts "
            "JOIN chunks c ON c.id=chunks_fts.chunk_id "
            "JOIN documents d ON d.id=c.document_id"
            + index_join
            + " WHERE chunks_fts.workspace_id=? AND chunks_fts MATCH ? "
            "AND c.superseded=0 AND d.deleted_at IS NULL"
            + scope_sql
            + " ORDER BY rank LIMIT ?"
        )
        params = (
            ([index_id] if index_id else [])
            + [workspace_id, fts_query(question)]
            + scope_params
            + [max(30, top_k * 5)]
        )
        lexical_rows = connection.execute(lexical_sql, params).fetchall()
    except sqlite3.OperationalError:
        lexical_rows = []

    # Dense pass. Only ids and embeddings are read for the scan; full rows and
    # text are fetched later for the top-scoring subset. Scoring and JSON
    # decoding run in the Rust core (or NumPy fallback), never in a Python
    # loop over every chunk.
    dense_rows: list[sqlite3.Row] = []
    dense_scores: dict[str, float] = {}
    dense_order: list[tuple[str, float]] = []
    if use_dense and embedding:
        dense_limit = int(os.getenv("KNOWLEDGEOS_DENSE_SCAN_LIMIT", "50000"))
        dense_sql = (
            "SELECT c.id AS id, "
            f"{dense_blob} AS embedding_blob, {dense_json} AS embedding_json "
            "FROM chunks c JOIN documents d ON d.id=c.document_id"
            + dense_join
            + " WHERE c.workspace_id=? AND c.superseded=0 AND d.deleted_at IS NULL"
            + scope_sql
            + " LIMIT ?"
        )
        dense_params = (
            ([index_id] if index_id else [])
            + [workspace_id]
            + scope_params
            + [dense_limit]
        )
        cache_key = (
            database_identity(connection),
            workspace_id,
            index_id or "",
            scope_sql,
            tuple(str(value) for value in scope_params),
            dense_limit,
        )
        dense_scores = _dense_scores(connection, embedding, dense_sql, dense_params, cache_key)
        if dense_scores:
            dense_keep = max(40, top_k * 8)
            dense_order = sorted(dense_scores.items(), key=lambda item: item[1], reverse=True)
            top_dense_ids = [chunk_id for chunk_id, _score in dense_order[:dense_keep]]
            for offset in range(0, len(top_dense_ids), 400):
                batch = top_dense_ids[offset:offset + 400]
                mark = ",".join("?" * len(batch))
                dense_rows.extend(
                    connection.execute(
                        f"SELECT {_CHUNK_COLUMNS}, {_DOC_COLUMNS} "
                        "FROM chunks c JOIN documents d ON d.id=c.document_id "
                        f"WHERE c.id IN ({mark})",
                        batch,
                    ).fetchall()
                )

    by_id: dict[str, sqlite3.Row] = {row["id"]: row for row in lexical_rows}
    for row in dense_rows:
        by_id.setdefault(row["id"], row)
    lexical_rank = {row["id"]: rank for rank, row in enumerate(lexical_rows, start=1)}
    dense_rank = {
        chunk_id: rank
        for rank, (chunk_id, _score) in enumerate(dense_order, start=1)
    }
    terms = list(dict.fromkeys(query_terms(question)))
    candidate_ids = list(by_id.keys())
    overlaps = _lexical_overlaps(terms, candidate_ids, by_id)
    lexical_scores = dict(zip(candidate_ids, overlaps))

    candidates: list[dict[str, Any]] = []
    for chunk_id, row in by_id.items():
        lexical = lexical_scores.get(chunk_id, 0.0)
        dense = dense_scores.get(chunk_id, 0.0)
        bm25_position = lexical_rank.get(chunk_id)
        dense_position = dense_rank.get(chunk_id)
        source = "both" if bm25_position and dense_position else "bm25" if bm25_position else "dense"
        # The fused reranker score ranks candidates; the evidence score is the
        # strongest independent relevance signal. Gating on the fused score
        # alone rejects chunks that match every query term but score a lower
        # dense similarity (for example after a provider/embedding change).
        candidates.append({
            "chunk_id": row["id"], "document_id": row["document_id"], "filename": row["filename"],
            "source": source, "cosine": dense, "bm25_rank": bm25_position,
            "lexical_score": lexical,
            "rrf_score": (1 / (60 + bm25_position) if bm25_position else 0) + (1 / (60 + dense_position) if dense_position else 0),
            "reranker_score": lexical * 0.55 + max(0, dense) * 0.45,
            "evidence_score": max(lexical, max(0.0, dense)), "excerpt": row["text"],
        })
    candidates.sort(key=lambda value: (value["reranker_score"], value["rrf_score"]), reverse=True)
    citations = []
    for candidate in candidates[:top_k]:
        row = by_id[candidate["chunk_id"]]
        subject = row["subject"] if "subject" in row.keys() else None
        semester = row["semester"] if "semester" in row.keys() else None
        exam_year = row["exam_year"] if "exam_year" in row.keys() else None
        exam_type = row["exam_type"] if "exam_type" in row.keys() else None
        citations.append({
            "chunk_id": row["id"], "document_id": row["document_id"], "filename": row["filename"],
            "path": row["path"], "line_start": row["line_start"], "line_end": row["line_end"],
            "version": row["document_version"], "excerpt": row["text"],
            "chunk_type": row["chunk_type"] or "text", "page_number": row["page_number"],
            "section": row["section"], "start_offset": row["start_offset"],
            "end_offset": row["end_offset"], "score": candidate["reranker_score"],
            "lexical_score": candidate["lexical_score"], "evidence_score": candidate["evidence_score"],
            "subject": subject, "semester": semester, "exam_year": exam_year, "exam_type": exam_type,
            "metadata_label": metadata_label({"subject": subject, "semester": semester, "exam_year": exam_year, "exam_type": exam_type}),
            "verification": "unverified",
        })
    return candidates[:top_k], citations
