"""Knowledge-graph extraction and Graph RAG retrieval.

The catalog graph (``api/graph.py``) projects documents and chunks. This module
builds a second, semantic graph over the same chunks: entities (techniques,
models, acronyms, concepts) and their co-occurrence relations. It needs no LLM
and no external service: extraction is deterministic and local.

Stored tables (see ``db.py``):
- ``kg_entities``       one row per normalized entity name per workspace.
- ``kg_chunk_entities`` links chunks to the entities they mention.
- ``kg_relations``      weighted entity-to-entity edges (co-occurrence).

Graph RAG retrieval:
1. Match question terms against entity names to find seed entities.
2. Expand one hop over relations to reach related entities.
3. Collect chunks linked to seeds (weight 1.0) and neighbors (weight 0.45).
4. Rank chunks by entity weight, then blend lexical overlap.

``answer_question`` fuses these graph candidates with the FTS5/dense hybrid
candidates through reciprocal ranks, or serves either one alone when the
request selects a single mode.
"""
from __future__ import annotations

import re
import threading
import uuid
from typing import Any

from .retrieval import database_identity, document_filter_clauses, retrieval_revision
from .utils import now_ms, query_terms

_ENTITY_CACHE: dict[tuple[str, str], tuple[int, list[tuple[str, str, str, str, int]]]] = {}
_ENTITY_CACHE_LOCK = threading.Lock()
_GRAPH_TOKEN_CACHE: dict[str, frozenset[str]] = {}
_GRAPH_TOKEN_LOCK = threading.Lock()
_GRAPH_TOKEN_MAX = 12000


def _graph_tokens(chunk_id: str, text: str) -> frozenset[str]:
    with _GRAPH_TOKEN_LOCK:
        cached = _GRAPH_TOKEN_CACHE.get(chunk_id)
    if cached is not None:
        return cached
    tokens = frozenset(token.casefold() for token in _WORD_RE.findall(text or ""))
    with _GRAPH_TOKEN_LOCK:
        if len(_GRAPH_TOKEN_CACHE) >= _GRAPH_TOKEN_MAX:
            _GRAPH_TOKEN_CACHE.pop(next(iter(_GRAPH_TOKEN_CACHE)))
        _GRAPH_TOKEN_CACHE[chunk_id] = tokens
    return tokens

_GRAPH_CHUNK_COLUMNS = (
    "c.id, c.workspace_id, c.document_id, c.version, c.ordinal, c.text, "
    "c.line_start, c.line_end, c.section, c.symbol, c.chunk_type, c.page_number, "
    "c.start_offset, c.end_offset, c.tokens, c.superseded"
)
_GRAPH_DOC_COLUMNS = (
    "d.filename, d.path, d.version AS document_version, "
    "d.subject, d.semester, d.exam_year, d.exam_type"
)

_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:[-'][A-Za-z0-9]+)*|\d+[A-Za-z][A-Za-z0-9]*")
_HAS_DIGIT = re.compile(r"\d")
_STRONG_CAMEL = re.compile(r"[a-z][A-Z]")
_BREAK_CHARS = set(",;:.!?()[]{}\"'\n\t")
_CONNECTORS = {"of", "for", "and", "in", "on", "with", "the", "de", "von", "van", "to", "a", "an", "using", "via", "from", "by"}
# Capitalized words that start sentences or label document structure; they are
# not entities on their own.
_STOP_ENTITIES = {
    "a", "an", "the", "this", "that", "these", "those", "it", "its", "they", "their", "them",
    "we", "our", "us", "you", "your", "he", "she", "his", "her", "i", "in", "on", "at", "for",
    "with", "from", "by", "as", "to", "of", "and", "or", "but", "if", "then", "than", "so",
    "when", "while", "where", "which", "who", "what", "why", "how", "there", "here",
    "however", "therefore", "thus", "also", "moreover", "furthermore", "finally", "first",
    "second", "third", "next", "last", "note", "example", "figure", "fig", "table", "section",
    "equation", "algorithm", "appendix", "abstract", "introduction", "conclusion", "results",
    "references", "acknowledgments", "proof", "theorem", "lemma", "let", "given", "using",
    "unlike", "because", "although", "though", "since", "after", "before", "between", "among",
    "each", "every", "both", "some", "many", "most", "all", "any", "other", "another", "such",
    "can", "could", "may", "might", "must", "should", "would", "will", "shall", "do", "does",
    "did", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "not",
    "no", "yes", "only", "just", "very", "more", "less", "one", "two", "three", "paper",
    "model", "models", "method", "methods", "data", "training", "loss", "results", "work",
    "we", "our", "their", "its",
}
# Headings that describe structure instead of content.
_GENERIC_HEADINGS = {"abstract", "introduction", "conclusion", "conclusions", "results", "references", "acknowledgments", "related work", "background", "appendix", "method", "methods", "experiments", "evaluation"}


def _clean_name(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip().strip(".,;:!?()[]{}\"'")).strip()


def normalize_entity(value: str) -> str:
    name = _clean_name(value).casefold()
    name = re.sub(r"['\u2019]s$", "", name)
    return name


def _entity_kind(name: str, *, heading: bool = False) -> str:
    compact = name.replace("-", "").replace(" ", "")
    if heading:
        return "topic"
    if len(compact) >= 2 and compact.isupper() and any(ch.isalpha() for ch in compact):
        return "acronym"
    if _HAS_DIGIT.search(name) and any(ch.isupper() for ch in name):
        return "acronym"
    return "concept"


def _is_strong(word: str) -> bool:
    """Acronym, digit-bearing name, or camel-case name such as LoRA."""
    if word.casefold() in _STOP_ENTITIES:
        return False
    compact = word.replace("-", "")
    if len(compact) >= 2 and compact.isupper() and any(ch.isalpha() for ch in compact):
        return True
    head = word.split("-", 1)[0]
    if len(head) >= 2 and head.isupper() and any(ch.isalpha() for ch in head):
        return True
    if _HAS_DIGIT.search(word) and any(ch.isupper() for ch in word):
        return True
    return bool(_STRONG_CAMEL.search(word))


def _valid_single(word: str) -> bool:
    if word.casefold() in _STOP_ENTITIES or len(word) < 2:
        return False
    if _is_strong(word):
        return True
    return len(word) >= 3 and word[0].isupper()


def extract_entities(text: str, section: str | None = None, *, limit: int = 24) -> list[tuple[str, str, int]]:
    """Return ``(name, kind, occurrences)`` for the entities in ``text``.

    Deterministic and fast: acronyms, camel-case names and runs of
    capitalized words are extracted; sentence starters, connectors, and
    structural labels are filtered. Section headings contribute "topic"
    entities.
    """
    if not text or not text.strip():
        return []
    found: dict[str, list[Any]] = {}  # norm -> [name, kind, count, priority]

    def add(raw: str, kind: str | None = None, *, heading: bool = False, weight: int = 1) -> None:
        name = _clean_name(raw)
        if not name or len(name) > 80:
            return
        words = name.split()
        if len(words) > 8:
            return
        norm = normalize_entity(name)
        if len(norm) < 2 or norm in _STOP_ENTITIES:
            return
        if heading and norm in _GENERIC_HEADINGS:
            return
        resolved_kind = kind or _entity_kind(name, heading=heading)
        entry = found.get(norm)
        if entry is None:
            found[norm] = [name, resolved_kind, weight, 2 if heading else (1 if resolved_kind == "acronym" else 0)]
        else:
            entry[2] += weight
            if heading:
                entry[1] = "topic"
                entry[3] = max(entry[3], 2)
            elif resolved_kind == "acronym" and entry[1] == "concept":
                entry[1] = "acronym"
                entry[3] = max(entry[3], 1)

    if section:
        for part in re.split(r"\s*(?:>|/)\s*", section):
            cleaned = _clean_name(part)
            if cleaned and len(cleaned) <= 80 and cleaned.casefold() not in _GENERIC_HEADINGS:
                add(cleaned, "topic", heading=True, weight=1)

    tokens = [(match.group(0), match.start(), match.end()) for match in _WORD_RE.finditer(text)]
    run: list[tuple[str, int, int, bool]] = []
    prev_end = 0

    def preceded_by_boundary(position: int) -> bool:
        if position <= 0:
            return True
        left = text[max(0, position - 6):position].rstrip()
        return not left or left[-1] in ".!?:;\n"

    def flush_run() -> None:
        nonlocal run
        while run and (not run[0][3] or run[0][0].casefold() in _STOP_ENTITIES):
            run.pop(0)
        while run and (not run[-1][3] or run[-1][0].casefold() in _STOP_ENTITIES):
            run.pop()
        if not run:
            return
        words = [entry[0] for entry in run]
        if len(run) == 1:
            word, start, _end, _cap = run[0]
            if _valid_single(word) and (not preceded_by_boundary(start) or _is_strong(word)):
                add(word)
        elif len(words) <= 8 and any(_valid_single(word) for word in words):
            add(" ".join(words))
        run = []

    for token, start, end in tokens:
        if run and any(ch in _BREAK_CHARS for ch in text[prev_end:start]):
            flush_run()
        if _is_strong(token):
            flush_run()
            add(token)
        elif token[0].isupper():
            run.append((token, start, end, True))
        elif token.casefold() in _CONNECTORS and run:
            run.append((token, start, end, False))
        else:
            flush_run()
        prev_end = end
    flush_run()

    ranked = sorted(found.values(), key=lambda item: (item[3], item[2]), reverse=True)[:limit]
    return [(name, kind, count) for name, kind, count, _ in ranked]


# --------------------------------------------------------------------------- #
# Storage
# --------------------------------------------------------------------------- #

def _upsert_entities(
    connection: Any,
    workspace_id: str,
    entity_map: dict[str, tuple[str, str, int, int]],
) -> dict[str, str]:
    """Upsert ``norm -> (name, kind, mentions, priority)`` and return IDs."""
    if not entity_map:
        return {}
    timestamp = now_ms()
    connection.executemany(
        "INSERT INTO kg_entities(id, workspace_id, name, norm, kind, mentions, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?) "
        "ON CONFLICT(workspace_id, norm) DO UPDATE SET "
        "mentions = kg_entities.mentions + excluded.mentions, updated_at = excluded.updated_at",
        [
            (str(uuid.uuid4()), workspace_id, name, norm, kind, mentions, timestamp)
            for norm, (name, kind, mentions, _priority) in entity_map.items()
        ],
    )
    norms = list(entity_map.keys())
    ids: dict[str, str] = {}
    for offset in range(0, len(norms), 400):
        batch = norms[offset:offset + 400]
        placeholders = ",".join("?" * len(batch))
        for row in connection.execute(
            f"SELECT id, norm FROM kg_entities WHERE workspace_id=? AND norm IN ({placeholders})",
            [workspace_id, *batch],
        ):
            ids[row["norm"]] = row["id"]
    return ids


def _index_rows(connection: Any, workspace_id: str, rows: list[tuple[str, str, str, str]]) -> int:
    """Index ``(chunk_id, document_id, section, text)`` rows into the graph."""
    per_chunk: list[tuple[str, str, list[tuple[str, str, int]]]] = []
    entity_map: dict[str, tuple[str, str, int, int]] = {}
    for chunk_id, document_id, section, text in rows:
        entities = extract_entities(text, section)
        if not entities:
            continue
        per_chunk.append((chunk_id, document_id, entities))
        for name, kind, mentions in entities:
            norm = normalize_entity(name)
            existing = entity_map.get(norm)
            priority = 2 if kind == "topic" else (1 if kind == "acronym" else 0)
            if existing is None:
                entity_map[norm] = (name, kind, mentions, priority)
            else:
                merged_kind = existing[1]
                if kind == "topic":
                    merged_kind = "topic"
                elif kind == "acronym" and merged_kind == "concept":
                    merged_kind = "acronym"
                entity_map[norm] = (
                    existing[0],
                    merged_kind,
                    existing[2] + mentions,
                    max(existing[3], priority),
                )
    if not per_chunk:
        return 0
    ids = _upsert_entities(connection, workspace_id, entity_map)
    timestamp = now_ms()
    chunk_links: list[tuple[str, str, str, float]] = []
    relation_weights: dict[tuple[str, str, str], float] = {}
    for chunk_id, document_id, entities in per_chunk:
        linked: list[str] = []
        for name, _kind, mentions in entities:
            entity_id = ids.get(normalize_entity(name))
            if not entity_id:
                continue
            chunk_links.append((workspace_id, chunk_id, entity_id, float(mentions)))
            linked.append(entity_id)
        # Co-occurrence edges for entities that share a chunk. Cap the pair
        # explosion on very entity-dense chunks by keeping the 12 strongest.
        top = linked[:12]
        for index, src in enumerate(top):
            for dst in top[index + 1:]:
                if src == dst:
                    continue
                a, b = (src, dst) if src < dst else (dst, src)
                key = (a, b, "co_occurs")
                relation_weights[key] = relation_weights.get(key, 0.0) + 1.0
    if chunk_links:
        connection.executemany(
            "INSERT INTO kg_chunk_entities(workspace_id, chunk_id, entity_id, weight) "
            "VALUES (?, ?, ?, ?) "
            "ON CONFLICT(chunk_id, entity_id) DO UPDATE SET weight = excluded.weight",
            chunk_links,
        )
    if relation_weights:
        connection.executemany(
            "INSERT INTO kg_relations(id, workspace_id, src_id, dst_id, kind, weight, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT(workspace_id, src_id, dst_id, kind) DO UPDATE SET "
            "weight = kg_relations.weight + excluded.weight",
            [
                (str(uuid.uuid4()), workspace_id, src, dst, kind, weight, timestamp)
                for (src, dst, kind), weight in relation_weights.items()
            ],
        )
    return len(chunk_links)


def _drop_orphans(connection: Any, workspace_id: str) -> None:
    connection.execute(
        "DELETE FROM kg_entities WHERE workspace_id=? AND NOT EXISTS ("
        "SELECT 1 FROM kg_chunk_entities kce WHERE kce.entity_id=kg_entities.id)",
        (workspace_id,),
    )
    connection.execute(
        "DELETE FROM kg_relations WHERE workspace_id=? AND ("
        "NOT EXISTS (SELECT 1 FROM kg_entities e WHERE e.id=kg_relations.src_id) "
        "OR NOT EXISTS (SELECT 1 FROM kg_entities e WHERE e.id=kg_relations.dst_id))",
        (workspace_id,),
    )


def remove_chunks_from_graph(connection: Any, workspace_id: str, chunk_ids: list[str]) -> None:
    """Remove graph links for replaced chunks, then drop orphan nodes/edges."""
    if not chunk_ids:
        return
    for offset in range(0, len(chunk_ids), 400):
        batch = chunk_ids[offset:offset + 400]
        placeholders = ",".join("?" * len(batch))
        connection.execute(
            f"DELETE FROM kg_chunk_entities WHERE workspace_id=? AND chunk_id IN ({placeholders})",
            [workspace_id, *batch],
        )
    _drop_orphans(connection, workspace_id)


def index_document_graph(connection: Any, workspace_id: str, document_id: str, chunks: list[dict[str, Any]]) -> int:
    """Index a document's active chunks into the entity graph."""
    rows = [
        (chunk["id"], document_id, chunk.get("section") or "", chunk.get("text") or "")
        for chunk in chunks
    ]
    return _index_rows(connection, workspace_id, rows)


def rebuild_workspace_graph(connection: Any, workspace_id: str) -> dict[str, int]:
    """Rebuild the entity graph for one workspace from its active chunks."""
    connection.execute("DELETE FROM kg_relations WHERE workspace_id=?", (workspace_id,))
    connection.execute("DELETE FROM kg_chunk_entities WHERE workspace_id=?", (workspace_id,))
    connection.execute("DELETE FROM kg_entities WHERE workspace_id=?", (workspace_id,))
    rows = connection.execute(
        "SELECT c.id, c.document_id, COALESCE(c.section, '') AS section, c.text "
        "FROM chunks c JOIN documents d ON d.id=c.document_id "
        "WHERE c.workspace_id=? AND c.superseded=0 AND d.deleted_at IS NULL",
        (workspace_id,),
    ).fetchall()
    links = 0
    for offset in range(0, len(rows), 250):
        batch = rows[offset:offset + 250]
        links += _index_rows(
            connection,
            workspace_id,
            [(row["id"], row["document_id"], row["section"], row["text"]) for row in batch],
        )
    entities = connection.execute("SELECT COUNT(*) FROM kg_entities WHERE workspace_id=?", (workspace_id,)).fetchone()[0]
    relations = connection.execute("SELECT COUNT(*) FROM kg_relations WHERE workspace_id=?", (workspace_id,)).fetchone()[0]
    return {"entities": entities, "relations": relations, "chunk_links": links, "chunks": len(rows)}


def graph_stats(connection: Any, workspace_id: str) -> dict[str, Any]:
    entities = connection.execute("SELECT COUNT(*) FROM kg_entities WHERE workspace_id=?", (workspace_id,)).fetchone()[0]
    relations = connection.execute("SELECT COUNT(*) FROM kg_relations WHERE workspace_id=?", (workspace_id,)).fetchone()[0]
    links = connection.execute("SELECT COUNT(*) FROM kg_chunk_entities WHERE workspace_id=?", (workspace_id,)).fetchone()[0]
    top = [
        {"name": row["name"], "kind": row["kind"], "mentions": row["mentions"]}
        for row in connection.execute(
            "SELECT name, kind, mentions FROM kg_entities WHERE workspace_id=? ORDER BY mentions DESC, name LIMIT 25",
            (workspace_id,),
        ).fetchall()
    ]
    return {"entities": entities, "relations": relations, "chunk_links": links, "top_entities": top}


def ensure_graph_bootstrapped(connection: Any, workspace_id: str, *, max_chunks: int = 20_000) -> bool:
    """Build the graph once for an existing workspace that has chunks but no graph."""
    has_entities = connection.execute(
        "SELECT 1 FROM kg_entities WHERE workspace_id=? LIMIT 1", (workspace_id,)
    ).fetchone()
    if has_entities is not None:
        return False
    chunk_count = connection.execute(
        "SELECT COUNT(*) FROM chunks c JOIN documents d ON d.id=c.document_id "
        "WHERE c.workspace_id=? AND c.superseded=0 AND d.deleted_at IS NULL",
        (workspace_id,),
    ).fetchone()[0]
    if chunk_count == 0 or chunk_count > max_chunks:
        return False
    rebuild_workspace_graph(connection, workspace_id)
    return True


# --------------------------------------------------------------------------- #
# Retrieval
# --------------------------------------------------------------------------- #

_SEED_LIMIT = 8
_NEIGHBOR_LIMIT = 40


def _cached_entities(connection: Any, workspace_id: str) -> list[tuple[str, str, str, str, int]]:
    """Top entities for one workspace, reused until the graph changes."""
    key = (database_identity(connection), workspace_id)
    revision = retrieval_revision(connection)
    with _ENTITY_CACHE_LOCK:
        entry = _ENTITY_CACHE.get(key)
        if entry is not None and entry[0] == revision:
            return entry[1]
    rows = connection.execute(
        "SELECT id, name, norm, kind, mentions FROM kg_entities WHERE workspace_id=? "
        "ORDER BY mentions DESC LIMIT 5000",
        (workspace_id,),
    ).fetchall()
    entities = [
        (row["id"], row["name"], row["norm"], row["kind"], row["mentions"])
        for row in rows
    ]
    with _ENTITY_CACHE_LOCK:
        _ENTITY_CACHE[key] = (revision, entities)
        if len(_ENTITY_CACHE) > 16:
            _ENTITY_CACHE.pop(next(iter(_ENTITY_CACHE)))
    return entities


def _match_seed_entities(connection: Any, workspace_id: str, question: str) -> list[dict[str, Any]]:
    lowered = question.casefold()
    tokens = {term.casefold() for term in query_terms(question)}
    seeds: list[dict[str, Any]] = []
    for entity_id, name, norm, kind, mentions in _cached_entities(connection, workspace_id):
        if not norm or len(norm) < 2:
            continue
        if " " in norm or "-" in norm:
            matched = norm in lowered
        else:
            matched = norm in tokens
        if matched:
            seeds.append(
                {"id": entity_id, "name": name, "kind": kind, "mentions": mentions, "weight": 1.0, "seed": True}
            )
            if len(seeds) >= _SEED_LIMIT:
                break
    return seeds


def graph_retrieve(
    connection: Any,
    workspace_id: str,
    question: str,
    top_k: int,
    document_id: str | None = None,
    document_ids: list[str] | None = None,
    filters: dict[str, Any] | None = None,
    index_id: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """Retrieve chunks through the workspace entity graph.

    Returns ``(candidates, citations, graph_context)``. Candidates use the same
    keys as ``retrieval.retrieve`` so the caller can fuse or serve either set.
    ``graph_context`` describes the matched and expanded entities and edges.
    """
    seeds = _match_seed_entities(connection, workspace_id, question)
    context: dict[str, Any] = {"entities": [], "relations": [], "seed_count": len(seeds), "used": False}
    if not seeds:
        return [], [], context

    seed_ids = [seed["id"] for seed in seeds]
    placeholders = ",".join("?" * len(seed_ids))
    entity_weights: dict[str, float] = {seed["id"]: 1.0 for seed in seeds}
    by_id: dict[str, dict[str, Any]] = {seed["id"]: dict(seed) for seed in seeds}
    neighbor_weights: dict[str, float] = {}
    raw_edges: list[tuple[str, str, str, float]] = []
    for query in (
        f"SELECT r.src_id, r.dst_id, r.kind, r.weight FROM kg_relations r "
        f"WHERE r.workspace_id=? AND r.src_id IN ({placeholders})",
        f"SELECT r.src_id, r.dst_id, r.kind, r.weight FROM kg_relations r "
        f"WHERE r.workspace_id=? AND r.dst_id IN ({placeholders})",
    ):
        for row in connection.execute(query, [workspace_id, *seed_ids]):
            src, dst = row["src_id"], row["dst_id"]
            other = dst if src in entity_weights else src
            neighbor_weights[other] = neighbor_weights.get(other, 0.0) + float(row["weight"])
            raw_edges.append((src, dst, row["kind"], float(row["weight"])))

    top_neighbors = sorted(neighbor_weights.items(), key=lambda item: item[1], reverse=True)[:_NEIGHBOR_LIMIT]
    neighbor_ids = [entity_id for entity_id, _ in top_neighbors if entity_id not in entity_weights]
    for entity_id, weight in top_neighbors:
        if entity_id in entity_weights:
            continue
        # Saturating weight: repeated co-occurrence adds confidence but a
        # neighbor never outweighs a directly matched seed entity.
        entity_weights[entity_id] = 0.45 * min(1.0, (weight / (weight + 2.0)) * 1.6)
    if neighbor_ids:
        placeholders = ",".join("?" * len(neighbor_ids))
        for row in connection.execute(
            f"SELECT id, name, kind, mentions FROM kg_entities WHERE workspace_id=? AND id IN ({placeholders})",
            [workspace_id, *neighbor_ids],
        ):
            by_id[row["id"]] = {
                "id": row["id"], "name": row["name"], "kind": row["kind"],
                "mentions": row["mentions"], "weight": round(entity_weights[row["id"]], 4), "seed": False,
            }
    for entity_id, weight in top_neighbors:
        if entity_id in entity_weights and entity_id in by_id and not by_id[entity_id].get("seed"):
            by_id[entity_id]["weight"] = round(entity_weights[entity_id], 4)

    for src, dst, kind, weight in raw_edges:
        if src in by_id and dst in by_id:
            context["relations"].append({
                "source": by_id[src]["name"], "target": by_id[dst]["name"],
                "kind": kind, "weight": round(weight, 2),
            })
    context["relations"].sort(key=lambda edge: edge["weight"], reverse=True)
    context["relations"] = context["relations"][:80]
    context["entities"] = sorted(by_id.values(), key=lambda item: (not item["seed"], -item["weight"], -item["mentions"]))
    context["entities"] = [dict(entity, matched=bool(entity["seed"])) for entity in context["entities"]]

    active_entities = [entity_id for entity_id in by_id if entity_id in entity_weights]
    if not active_entities:
        return [], [], context

    # Scope clauses shared with hybrid retrieval (catalog filters and documents).
    scope_clauses: list[str] = []
    scope_params: list[Any] = []
    if document_id:
        scope_clauses.append("c.document_id=?")
        scope_params.append(document_id)
    if document_ids:
        mark = ",".join("?" * len(document_ids))
        scope_clauses.append(f"c.document_id IN ({mark})")
        scope_params.extend(document_ids)
    if filters:
        filter_clauses, filter_params = document_filter_clauses(filters, "d", "fc")
        scope_clauses.extend(filter_clauses)
        scope_params.extend(filter_params)
    scope_sql = (" AND " + " AND ".join(scope_clauses)) if scope_clauses else ""
    index_join = " JOIN index_chunks ic ON ic.chunk_id=c.id AND ic.index_id=?" if index_id else ""

    mark = ",".join("?" * len(active_entities))
    links = connection.execute(
        "SELECT kce.chunk_id, kce.entity_id, kce.weight "
        "FROM kg_chunk_entities kce "
        "JOIN chunks c ON c.id=kce.chunk_id "
        "JOIN documents d ON d.id=c.document_id "
        + index_join
        + f" WHERE kce.workspace_id=? AND kce.entity_id IN ({mark}) "
        "AND c.superseded=0 AND d.deleted_at IS NULL"
        + scope_sql
        + " LIMIT 6000",
        ([index_id] if index_id else [])
        + [workspace_id, *active_entities]
        + scope_params,
    ).fetchall()

    chunk_scores: dict[str, float] = {}
    chunk_matches: dict[str, list[str]] = {}
    for row in links:
        entity_weight = entity_weights.get(row["entity_id"], 0.0)
        if entity_weight <= 0:
            continue
        chunk_id = row["chunk_id"]
        chunk_scores[chunk_id] = chunk_scores.get(chunk_id, 0.0) + entity_weight * float(row["weight"])
        chunk_matches.setdefault(chunk_id, []).append(by_id[row["entity_id"]]["name"])

    if not chunk_scores:
        return [], [], context

    shortlist = sorted(chunk_scores.items(), key=lambda item: item[1], reverse=True)[: max(40, top_k * 8)]
    shortlist_ids = [chunk_id for chunk_id, _ in shortlist]
    mark = ",".join("?" * len(shortlist_ids))
    rows_by_id: dict[str, Any] = {}
    for row in connection.execute(
        f"SELECT {_GRAPH_CHUNK_COLUMNS}, {_GRAPH_DOC_COLUMNS} FROM chunks c "
        f"JOIN documents d ON d.id=c.document_id WHERE c.id IN ({mark})",
        shortlist_ids,
    ):
        rows_by_id[row["id"]] = row

    terms = {term.casefold() for term in query_terms(question)}
    top_score = shortlist[0][1] or 1.0
    candidates: list[dict[str, Any]] = []
    for chunk_id, raw_score in shortlist:
        row = rows_by_id.get(chunk_id)
        if row is None:
            continue
        text_tokens = _graph_tokens(chunk_id, row["text"] or "")
        lexical = (len(terms & text_tokens) / len(terms)) if terms else 0.0
        graph_score = min(1.0, raw_score / top_score)
        candidates.append({
            "chunk_id": chunk_id,
            "document_id": row["document_id"],
            "filename": row["filename"],
            "source": "graph",
            "cosine": 0.0,
            "bm25_rank": None,
            "lexical_score": lexical,
            "graph_score": round(graph_score, 4),
            "graph_entities": sorted(set(chunk_matches.get(chunk_id, [])))[:8],
            "rrf_score": 0.0,
            "reranker_score": round(0.7 * graph_score + 0.3 * lexical, 4),
            "evidence_score": round(max(graph_score, lexical), 4),
            "excerpt": row["text"],
        })
    candidates.sort(key=lambda value: (value["reranker_score"], value["rrf_score"]), reverse=True)
    for rank, candidate in enumerate(candidates, start=1):
        candidate["rrf_score"] = round(1.0 / (60 + rank), 6)
    top = candidates[:top_k]

    citations = [
        {
            "chunk_id": row["id"], "document_id": row["document_id"], "filename": row["filename"],
            "path": row["path"], "line_start": row["line_start"], "line_end": row["line_end"],
            "version": row["document_version"], "excerpt": row["text"],
            "chunk_type": row["chunk_type"] or "text", "page_number": row["page_number"],
            "section": row["section"], "start_offset": row["start_offset"],
            "end_offset": row["end_offset"], "score": candidate["reranker_score"],
            "lexical_score": candidate["lexical_score"], "evidence_score": candidate["evidence_score"],
            "graph_score": candidate["graph_score"], "graph_entities": candidate["graph_entities"],
            "subject": row["subject"] if "subject" in row.keys() else None,
            "semester": row["semester"] if "semester" in row.keys() else None,
            "exam_year": row["exam_year"] if "exam_year" in row.keys() else None,
            "exam_type": row["exam_type"] if "exam_type" in row.keys() else None,
            "verification": "unverified",
        }
        for candidate in top
        for row in (rows_by_id[candidate["chunk_id"]],)
    ]
    context["used"] = bool(candidates)
    context["candidate_count"] = len(candidates)
    return candidates, citations, context


def fuse_graph_candidates(
    hybrid_candidates: list[dict[str, Any]],
    graph_candidates: list[dict[str, Any]],
    top_k: int,
    *,
    graph_weight: float = 0.35,
) -> list[dict[str, Any]]:
    """Fuse ranked hybrid and graph candidates through reciprocal ranks.

    Chunks found by both retrievers combine their RRF scores and blend their
    rerank scores. Chunks found by only one retriever keep their own score,
    discounted for graph-only chunks so strong lexical/dense hits still lead.
    """
    merged: dict[str, dict[str, Any]] = {}
    for rank, original in enumerate(graph_candidates, start=1):
        item = dict(original)
        item["rrf_score"] = max(float(item.get("rrf_score") or 0.0), 1.0 / (60 + rank))
        item["reranker_score"] = round(graph_weight * float(item.get("graph_score") or 0.0) + (1 - graph_weight) * float(item.get("lexical_score") or 0.0), 4)
        item["source"] = "graph"
        merged[item["chunk_id"]] = item
    for rank, original in enumerate(hybrid_candidates, start=1):
        item = dict(original)
        rrf = max(float(item.get("rrf_score") or 0.0), 1.0 / (60 + rank))
        other = merged.get(item["chunk_id"])
        if other is not None:
            item["rrf_score"] = round(rrf + float(other.get("rrf_score") or 0.0), 6)
            item["graph_score"] = other.get("graph_score", 0.0)
            item["graph_entities"] = other.get("graph_entities", [])
            item["reranker_score"] = round(
                (1 - graph_weight) * float(item.get("reranker_score") or 0.0)
                + graph_weight * float(other.get("graph_score") or 0.0),
                4,
            )
            item["source"] = "both"
            merged[item["chunk_id"]] = item
        else:
            item["rrf_score"] = round(rrf, 6)
            merged.setdefault(item["chunk_id"], item)
    fused = sorted(
        merged.values(),
        key=lambda item: (float(item.get("reranker_score") or 0.0), float(item.get("rrf_score") or 0.0)),
        reverse=True,
    )
    return fused[:top_k]
