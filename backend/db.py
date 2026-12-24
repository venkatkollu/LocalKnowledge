"""SQLite connection handling, schema, migrations and secrets-at-rest."""
from __future__ import annotations

import json
import os
import sqlite3
import sys
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from cryptography.fernet import InvalidToken

from .config import SETTINGS, SQLITE_BUSY_TIMEOUT_MS
from .fastcore import embedding_blob
from .security import PRIVATE_FILE_MODE, ensure_private_dir, set_private_mode
from .utils import now_ms


# SQLite has a single writer; serialize transactions inside this process.
DB_LOCK = threading.RLock()


SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS provider_profiles (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
  base_url TEXT NOT NULL, model TEXT NOT NULL, role TEXT NOT NULL, encrypted_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, failure_count INTEGER NOT NULL DEFAULT 0,
  unhealthy_until INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, name)
);
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
  description TEXT, overview TEXT, overview_updated_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, name)
);
CREATE INDEX IF NOT EXISTS idx_folders_workspace ON folders(workspace_id);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, filename TEXT NOT NULL, path TEXT NOT NULL,
  storage_path TEXT NOT NULL, extension TEXT NOT NULL, language TEXT NOT NULL, size_bytes INTEGER NOT NULL,
  content_hash TEXT NOT NULL, status TEXT NOT NULL, updated_at INTEGER NOT NULL, indexed_at INTEGER,
  version INTEGER NOT NULL DEFAULT 0, parser TEXT, chunker TEXT, embedding TEXT, error TEXT,
  progress REAL, stage TEXT, title TEXT, author TEXT, uploaded_at INTEGER, pages INTEGER,
  total_chunks INTEGER NOT NULL DEFAULT 0, folder_id TEXT,
  subject TEXT, semester TEXT, exam_year INTEGER, exam_type TEXT,
  metadata_json TEXT, metadata_source TEXT,
  deleted_at INTEGER, UNIQUE(workspace_id, content_hash)
);
CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
  content_hash TEXT NOT NULL, created_at INTEGER NOT NULL, current INTEGER NOT NULL DEFAULT 1,
  chunks INTEGER NOT NULL DEFAULT 0, reused INTEGER NOT NULL DEFAULT 0, newly_embedded INTEGER NOT NULL DEFAULT 0, note TEXT,
  UNIQUE(document_id, version)
);
CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
  ordinal INTEGER NOT NULL, text TEXT NOT NULL, line_start INTEGER NOT NULL, line_end INTEGER NOT NULL,
  section TEXT, symbol TEXT, chunk_type TEXT, page_number INTEGER,
  start_offset INTEGER, end_offset INTEGER, tokens INTEGER NOT NULL, embedding_json TEXT,
  superseded INTEGER NOT NULL DEFAULT 0,
  UNIQUE(document_id, version, ordinal)
);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, chunk_id UNINDEXED, workspace_id UNINDEXED, document_id UNINDEXED);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, document_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL,
  stage TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, idempotency_key TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, idempotency_key)
);
CREATE TABLE IF NOT EXISTS index_versions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL,
  embedding TEXT, dimensions INTEGER, documents INTEGER NOT NULL DEFAULT 0, chunks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, built_at INTEGER, validated INTEGER NOT NULL DEFAULT 0, evaluated INTEGER NOT NULL DEFAULT 0,
  evaluation_score REAL, notes TEXT
);
CREATE TABLE IF NOT EXISTS index_chunks (
  index_id TEXT NOT NULL, workspace_id TEXT NOT NULL, chunk_id TEXT NOT NULL,
  PRIMARY KEY(index_id, chunk_id)
);
CREATE INDEX IF NOT EXISTS idx_index_chunks_workspace ON index_chunks(workspace_id, index_id);
CREATE TABLE IF NOT EXISTS index_chunk_embeddings (
  index_id TEXT NOT NULL, workspace_id TEXT NOT NULL, chunk_id TEXT NOT NULL,
  embedding_json TEXT NOT NULL, model TEXT NOT NULL,
  PRIMARY KEY(index_id, chunk_id)
);
CREATE INDEX IF NOT EXISTS idx_index_chunk_embeddings_workspace ON index_chunk_embeddings(workspace_id, index_id);
CREATE TABLE IF NOT EXISTS cache_entries (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, index_version TEXT NOT NULL, model_profile_id TEXT,
  prompt_version TEXT NOT NULL, query_hash TEXT NOT NULL, query_text TEXT NOT NULL, embedding_json TEXT,
  response_json TEXT NOT NULL, confidence REAL NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  filter_fingerprint TEXT, intent_class TEXT,
  UNIQUE(workspace_id, index_version, model_profile_id, prompt_version, query_hash)
);
CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL, workspace_id TEXT NOT NULL, route TEXT NOT NULL,
  cache_hit INTEGER NOT NULL DEFAULT 0, model_profile_id TEXT, model TEXT, index_version TEXT,
  prompt_version TEXT NOT NULL, stage_timings_json TEXT NOT NULL, token_counts_json TEXT,
  cost_estimate REAL, outcome TEXT, error_code TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  detail TEXT, document_id TEXT, trace_id TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS golden_set (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, question TEXT NOT NULL,
  expected_document_id TEXT, expected_chunk_id TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS evaluations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, index_version TEXT NOT NULL,
  recall100 REAL NOT NULL, ndcg10 REAL NOT NULL, mrr10 REAL NOT NULL, passed INTEGER NOT NULL,
  compared_index TEXT, override_reason TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, trace_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating IN (-1, 1)), comment TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS routing_log (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, question TEXT NOT NULL,
  tier TEXT NOT NULL, rule_route TEXT, llm_route TEXT, route TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.0, reason TEXT NOT NULL,
  outcome TEXT, final_route TEXT, disagreement INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_routing_log_workspace ON routing_log(workspace_id);
CREATE INDEX IF NOT EXISTS idx_routing_log_outcome ON routing_log(outcome);
CREATE TABLE IF NOT EXISTS kg_entities (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, norm TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'concept', mentions INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL,
  UNIQUE(workspace_id, norm)
);
CREATE INDEX IF NOT EXISTS idx_kg_entities_workspace ON kg_entities(workspace_id, mentions DESC);
CREATE TABLE IF NOT EXISTS kg_chunk_entities (
  workspace_id TEXT NOT NULL, chunk_id TEXT NOT NULL, entity_id TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0,
  PRIMARY KEY(chunk_id, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_kg_chunk_entities_ws ON kg_chunk_entities(workspace_id, entity_id);
CREATE INDEX IF NOT EXISTS idx_kg_chunk_entities_chunk ON kg_chunk_entities(chunk_id);
CREATE TABLE IF NOT EXISTS kg_relations (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, src_id TEXT NOT NULL, dst_id TEXT NOT NULL,
  kind TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1.0, created_at INTEGER NOT NULL,
  UNIQUE(workspace_id, src_id, dst_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_kg_relations_src ON kg_relations(workspace_id, src_id);
CREATE INDEX IF NOT EXISTS idx_kg_relations_dst ON kg_relations(workspace_id, dst_id);
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0, color TEXT NOT NULL DEFAULT 'paper',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_workspace ON notes(workspace_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0, due_date TEXT, priority TEXT NOT NULL DEFAULT 'med',
  tag TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_workspace_due ON tasks(workspace_id, done, due_date);
CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, mode TEXT NOT NULL,
  minutes INTEGER NOT NULL, ended_at INTEGER NOT NULL, day TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_focus_workspace_day ON focus_sessions(workspace_id, day);
CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#E6EEE7', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_habits_workspace ON habits(workspace_id, created_at);
CREATE TABLE IF NOT EXISTS habit_days (
  habit_id TEXT NOT NULL, workspace_id TEXT NOT NULL, day TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(habit_id, day)
);
CREATE INDEX IF NOT EXISTS idx_habit_days_workspace ON habit_days(workspace_id, day);
CREATE TABLE IF NOT EXISTS data_revisions (
  name TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO data_revisions(name, revision) VALUES ('retrieval', 0);
CREATE TRIGGER IF NOT EXISTS trg_rev_chunks_ai AFTER INSERT ON chunks BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_chunks_au AFTER UPDATE ON chunks BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_chunks_ad AFTER DELETE ON chunks BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_documents_ai AFTER INSERT ON documents BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_documents_au AFTER UPDATE ON documents BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_documents_ad AFTER DELETE ON documents BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_index_chunks_ai AFTER INSERT ON index_chunks BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_index_chunks_ad AFTER DELETE ON index_chunks BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_index_emb_ai AFTER INSERT ON index_chunk_embeddings BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_index_emb_au AFTER UPDATE ON index_chunk_embeddings BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_index_emb_ad AFTER DELETE ON index_chunk_embeddings BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_entities_ai AFTER INSERT ON kg_entities BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_entities_au AFTER UPDATE ON kg_entities BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_entities_ad AFTER DELETE ON kg_entities BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_links_ai AFTER INSERT ON kg_chunk_entities BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_links_ad AFTER DELETE ON kg_chunk_entities BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_relations_ai AFTER INSERT ON kg_relations BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
CREATE TRIGGER IF NOT EXISTS trg_rev_kg_relations_ad AFTER DELETE ON kg_relations BEGIN
  UPDATE data_revisions SET revision=revision+1 WHERE name='retrieval';
END;
"""



@contextmanager
def db() -> Iterator[sqlite3.Connection]:
    # Keep every transaction short and make concurrent API/background writes wait
    # instead of immediately failing with "database is locked". DB_LOCK also
    # prevents this process's worker threads from competing for SQLite's single
    # writer slot; the busy timeout covers a second backend process/reloader.
    with DB_LOCK:
        connection = sqlite3.connect(SETTINGS.db_path, timeout=SQLITE_BUSY_TIMEOUT_MS / 1000, check_same_thread=False)
        connection.execute(f"PRAGMA busy_timeout={SQLITE_BUSY_TIMEOUT_MS}")
        connection.execute("PRAGMA foreign_keys=ON")
        # WAL + NORMAL keeps commits durable across app crashes while skipping
        # the per-commit fsync. Small caches stay in memory for short queries.
        connection.execute("PRAGMA synchronous=NORMAL")
        connection.execute("PRAGMA temp_store=MEMORY")
        connection.execute("PRAGMA cache_size=-16000")
        connection.row_factory = sqlite3.Row
        try:
            yield connection
            connection.commit()
        finally:
            connection.close()



def backup_database(connection: sqlite3.Connection, reason: str) -> Path:
    """Create a consistent, private SQLite snapshot before a migration."""
    backup_dir = SETTINGS.data_dir / "backups"
    ensure_private_dir(backup_dir)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    path = backup_dir / f"knowledgeos-{reason}-{stamp}.sqlite3"
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, PRIVATE_FILE_MODE)
    os.close(descriptor)
    destination = sqlite3.connect(path)
    try:
        connection.backup(destination)
        integrity = destination.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            raise RuntimeError(f"Backup integrity check failed for {path}: {integrity}")
    finally:
        destination.close()
    set_private_mode(path, PRIVATE_FILE_MODE)
    return path



def migrate_provider_keys(connection: sqlite3.Connection) -> tuple[int, int]:
    """Move provider keys from the legacy derived key to the dedicated key.

    Older builds encrypted provider keys with a key derived from the auth
    secret, which defaulted to a public constant. Rows that still decrypt with
    that legacy key are re-encrypted with the current Fernet key after a
    verified snapshot. Unknown keys are left untouched and reported.
    """
    rows = connection.execute("SELECT id, encrypted_key FROM provider_profiles").fetchall()
    pending: list[tuple[str, str]] = []
    failed = 0
    for row in rows:
        token = row["encrypted_key"].encode()
        try:
            SETTINGS.fernet.decrypt(token)
            continue
        except (InvalidToken, TypeError, ValueError):
            pass
        plaintext: str | None = None
        for legacy in SETTINGS.legacy_fernets:
            try:
                plaintext = legacy.decrypt(token).decode("utf-8")
                break
            except (InvalidToken, TypeError, ValueError, UnicodeDecodeError):
                continue
        if plaintext is None:
            failed += 1
            continue
        pending.append((row["id"], SETTINGS.fernet.encrypt(plaintext.encode()).decode()))
    if pending:
        backup_path = backup_database(connection, "pre-key-migration")
        replacements = [(new_token, provider_id) for provider_id, new_token in pending]
        connection.executemany("UPDATE provider_profiles SET encrypted_key=? WHERE id=?", replacements)
        # The snapshot is private, but its tokens were still encrypted with the
        # legacy key. Rewrite them so a stolen backup cannot expose provider keys.
        try:
            backup_connection = sqlite3.connect(backup_path)
            try:
                backup_connection.executemany("UPDATE provider_profiles SET encrypted_key=? WHERE id=?", replacements)
                backup_connection.commit()
            finally:
                backup_connection.close()
        except sqlite3.Error as exc:
            print(f"WARNING: could not re-encrypt provider keys in backup {backup_path}: {exc}", file=sys.stderr)
        print(
            f"Re-encrypted {len(pending)} provider key(s) with the dedicated encryption key; backup at {backup_path}",
            file=sys.stderr,
        )
    if failed:
        print(
            f"WARNING: {failed} provider key(s) could not be decrypted with the configured or legacy keys; re-enter them in Models",
            file=sys.stderr,
        )
    return len(pending), failed



def init_db() -> None:
    # Imported here to keep the schema/migration layer independent of the
    # retrieval and index modules that depend on it.
    from .indexes import refresh_index_membership

    with DB_LOCK, db() as connection:
        connection.executescript(SCHEMA)

        cache_columns = {row[1] for row in connection.execute("PRAGMA table_info(cache_entries)").fetchall()}
        if cache_columns and not {"filter_fingerprint", "intent_class"}.issubset(cache_columns):
            # Additive migration: verified snapshot before changing the shape.
            # Run this before any other migration writes so the backup sees a
            # settled database and cannot block on an open write transaction.
            backup_database(connection, "pre-cache-key-migration")
            if "filter_fingerprint" not in cache_columns:
                connection.execute("ALTER TABLE cache_entries ADD COLUMN filter_fingerprint TEXT")
            if "intent_class" not in cache_columns:
                connection.execute("ALTER TABLE cache_entries ADD COLUMN intent_class TEXT")

        # Additive metadata migrations. Existing rows keep NULLs for fields the
        # old build never captured instead of guessing values.
        document_columns = {row[1] for row in connection.execute("PRAGMA table_info(documents)").fetchall()}
        for column, ddl in (
            ("pages", "INTEGER"),
            ("title", "TEXT"),
            ("author", "TEXT"),
            ("uploaded_at", "INTEGER"),
            ("folder_id", "TEXT"),
            ("subject", "TEXT"),
            ("semester", "TEXT"),
            ("exam_year", "INTEGER"),
            ("exam_type", "TEXT"),
            ("metadata_json", "TEXT"),
            ("metadata_source", "TEXT"),
        ):
            if document_columns and column not in document_columns:
                connection.execute(f"ALTER TABLE documents ADD COLUMN {column} {ddl}")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_documents_folder ON documents(workspace_id, folder_id)")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_documents_workspace ON documents(workspace_id, deleted_at, updated_at DESC)")
        connection.execute("CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(workspace_id, document_id, superseded, ordinal)")
        chunk_columns = {row[1] for row in connection.execute("PRAGMA table_info(chunks)").fetchall()}
        for column, ddl in (
            ("chunk_type", "TEXT"),
            ("page_number", "INTEGER"),
            ("start_offset", "INTEGER"),
            ("end_offset", "INTEGER"),
            ("embedding_blob", "BLOB"),
        ):
            if chunk_columns and column not in chunk_columns:
                connection.execute(f"ALTER TABLE chunks ADD COLUMN {column} {ddl}")
        index_emb_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(index_chunk_embeddings)").fetchall()
        }
        if index_emb_columns and "embedding_blob" not in index_emb_columns:
            connection.execute("ALTER TABLE index_chunk_embeddings ADD COLUMN embedding_blob BLOB")
        # Backfill compact float32 embeddings once so dense scans never parse
        # large JSON arrays again.
        for table in ("chunks", "index_chunk_embeddings"):
            pending = connection.execute(
                f"SELECT rowid AS rid, embedding_json FROM {table} "
                "WHERE embedding_blob IS NULL AND embedding_json IS NOT NULL AND embedding_json != '[]'"
            ).fetchall()
            updates = []
            for row in pending:
                try:
                    vector = json.loads(row["embedding_json"])
                except (TypeError, ValueError, json.JSONDecodeError):
                    continue
                if isinstance(vector, list) and vector:
                    updates.append((embedding_blob(vector), row["rid"]))
            if updates:
                connection.executemany(
                    f"UPDATE {table} SET embedding_blob=? WHERE rowid=?", updates
                )
        if document_columns and "total_chunks" not in document_columns:
            connection.execute("ALTER TABLE documents ADD COLUMN total_chunks INTEGER NOT NULL DEFAULT 0")
        connection.execute(
            "UPDATE documents SET uploaded_at=updated_at WHERE uploaded_at IS NULL"
        )
        connection.execute("UPDATE chunks SET chunk_type='text' WHERE chunk_type IS NULL")

        # Keep active indexes self-contained. Candidate indexes stay snapshots
        # until they are activated; active ones track the live chunk set so new
        # documents remain searchable without mixing embedding spaces.
        for index_row in connection.execute("SELECT id, workspace_id FROM index_versions WHERE state='active'").fetchall():
            refresh_index_membership(connection, index_row["workspace_id"], index_row["id"])

        integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            raise RuntimeError(f"Database integrity check failed after migration: {integrity}")

        connection.execute("INSERT OR IGNORE INTO workspaces(id, name, created_at) VALUES (?, ?, ?)", ("default", "Default workspace", now_ms()))
        connection.commit()
        migrate_provider_keys(connection)

        # Build the entity graph once for existing workspaces that predate
        # Graph RAG. New ingests update the graph incrementally.
        from .graphrag import ensure_graph_bootstrapped

        for workspace_row in connection.execute(
            "SELECT DISTINCT workspace_id FROM chunks WHERE superseded=0"
        ).fetchall():
            ensure_graph_bootstrapped(connection, workspace_row["workspace_id"])
    set_private_mode(SETTINGS.db_path, PRIVATE_FILE_MODE)
    for suffix in ("-wal", "-shm"):
        sidecar = Path(f"{SETTINGS.db_path}{suffix}")
        if sidecar.exists():
            set_private_mode(sidecar, PRIVATE_FILE_MODE)
