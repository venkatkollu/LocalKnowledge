# Backend architecture

The backend is a FastAPI application assembled in `main.py`. `main.py` only
creates the app, installs CORS and the lifespan, and mounts the routers. All
request logic and domain behavior lives in the modules below it, so a feature
can be changed without editing the entry point.

## Layout

```
backend/
├── main.py          # Thin app assembler: CORS, lifespan, include_router only
├── config.py        # Environment constants + validated Settings (one instance)
├── runtime.py       # Thread pool and shared embedding/Ollama runtime state
├── security.py      # Private file modes, secret lifecycle, Fernet helpers
├── db.py            # SQLite connection, schema, migrations, backups
├── auth.py          # Principal and workspace/bearer authentication
├── utils.py         # Text, hashing, chunk splitting, vectors, query planning
├── chunking.py      # Structure-aware ChunkInfo adapter over utils.split_chunks
├── providers.py     # Provider profiles + batched OpenAI/Ollama embedding transport
├── ocr.py           # OCR engines (Tesseract / RapidOCR) and parallel page OCR
├── parsing.py       # PyMuPDF-first PDF/DOCX/XLSX/PPTX/CSV/HTML/image extraction
├── fastcore.py      # Rust core wrapper (cosine_json, lexical_overlap) + NumPy/Python fallbacks
├── documents.py     # Document catalog rows and API serialization
├── ingestion.py     # Upload storage, job queue, ingestion pipeline (+ graph indexing)
├── retrieval.py     # SQL catalog filters + hybrid FTS5/dense retrieval
├── graphrag.py      # Entity extraction, kg_* tables, Graph RAG retrieval + candidate fusion
├── routing.py       # Three-tier SQL/VECTOR/HYBRID query router
├── verification.py  # Claim splitting and deterministic entailment
├── cache.py         # Answer cache identity, lookup, store, eval guard
├── indexes.py       # Build/validate/evaluate/activate/rollback index lifecycle
├── answering.py     # Metadata answers, small talk, synthesis, retrieval-augmented answers
├── folders.py       # Folder notebooks, scoped document ids and overviews
├── metadata_extract.py # Exam-paper metadata and question extraction
├── notes.py         # Notes CRUD, tags and search
├── tasks.py         # Task CRUD and day counts
├── focus.py         # Pomodoro focus sessions and stats
├── habits.py        # Habit check-ins and streaks
├── streaks.py       # Shared calendar-day streak helper
├── workspace.py     # Dashboard summary across notes/tasks/focus/habits
└── api/             # Thin HTTP routers grouped by resource
    ├── chat.py
    ├── documents.py
    ├── evaluations.py
    ├── focus.py
    ├── folders.py
    ├── graph.py       # catalog graph + /api/graphrag/stats and /api/graphrag/rebuild
    ├── habits.py
    ├── indexes.py
    ├── models.py
    ├── notes.py
    ├── system.py
    ├── tasks.py
    └── workspace.py
```

## Dependency direction

Configuration and security sit at the bottom:

`config` → `security` → `utils` → `db` → `providers` → `retrieval` /
`graphrag` → `routing` / `indexes` → `ingestion` → `answering` → `api` → `main`.

A module may import from a lower layer, never from a higher one. Intentional
lazy imports are `indexes.refresh_index_membership` and
`graphrag.ensure_graph_bootstrapped` inside `db.init_db()`, plus
`config.SETTINGS` inside the encryption helpers.

`fastcore.py` and `ocr.py` are leaf helpers with optional native dependencies:
`fastcore` uses `localrag_core` (built from `rust/localrag-core`) and falls
back to NumPy/Python; `ocr` uses Tesseract or RapidOCR and returns empty text
when neither is available.

`main.py` must stay an assembler. Route handlers belong in `api/`; reusable
logic belongs in the domain modules. If a route needs behavior, call a module
function instead of copying it into the router.

## Request flow

`POST /api/chat` enters `api.chat`, which calls `answering.answer_question`:

1. `utils.route_query` extracts intent, filenames and document IDs. Optional
   `history` turns (the last few messages of the open conversation) make short
   follow-ups resolvable: the previous question is blended into the search
   query, the model receives a `<conversation>` block, and the evidence gate
   does not abstain on a follow-up that has a grounded previous answer.
2. Greetings short-circuit to a conversational response (no embedding call).
3. `routing.decide_route` classifies the question as `SQL`, `VECTOR` or
   `HYBRID`. The decision is logged to `routing_log` for later inspection.
4. Catalog questions are answered by the metadata SQL branch, which returns
   before retrieval and finalizes the routing outcome as `metadata_answer`.
   Follow-ups skip this branch so they are not answered with a repeated list.
5. Otherwise the retrieval mode (`payload.retrieval_mode`: `auto`, `hybrid`,
   `graph`, `hybrid_graph`) decides which retrievers run. Hybrid embeds the
   query through `providers.embed_text`, checks the answer cache, and calls
   `retrieval.retrieve`, which fuses FTS5/BM25 with Rust/NumPy cosine scoring
   scoped to the active index membership. Graph uses `graphrag.graph_retrieve`
   (seed entity match → one-hop expansion → entity-linked chunks) and skips
   the embedding call. `auto`/`hybrid_graph` fuse both candidate lists with
   `graphrag.fuse_graph_candidates`. Cache fingerprints include the retrieval
   mode. `_hybrid_retrieve` holds the hybrid/multi-part/cross-document passes.
6. The evidence gate abstains below `SETTINGS.abstain_threshold`; a provider
   failure returns the retrieved evidence with an uncertain decision.
7. `verification.verify_claims` scores each claim against its best citation.
8. A trace is written, the answer is cached when eligible, and the response is
   returned. `/api/chat/stream` emits citations, then the answer text as SSE
   events.

## Ingestion flow

`POST /api/documents` stores the original under `data/files/<workspace>/` and
queues a job. `ingestion.process_job` extracts text with `parsing.py`
(PyMuPDF text extraction, parallel Tesseract/RapidOCR for scanned pages),
splits it with `chunking.StructureAwareChunker` (which delegates to
`utils.split_chunks`), embeds chunks in batches through
`providers.embed_texts` (default 32 per request), and writes chunks, FTS5 rows,
document versions, graph entities/relations (`graphrag.index_document_graph`)
and index membership in one short transaction per phase. Provider calls never
hold a SQLite transaction open. Replaced chunks are removed from the graph;
purging a document removes its graph links and orphan nodes.

Chunks keep character offsets, line numbers, page spans, heading breadcrumbs
and a content type (`text`, `heading`, `table`, `figure`, `list`, `code`,
`equation`). The API and retrieval read the same metadata, so the splitter has
exactly one implementation.

## Graph projection and Graph RAG

`GET /api/graph` is the read-only projection behind the frontend lineage view.
It returns the current workspace, its documents and their version rows; passing
`document_id` adds up to `chunk_limit` chunk summaries for that one document.
Chunks carry page/line/section metadata and a short excerpt, never full text,
so opening a document costs one request instead of an N+1 scan.

## Storage and index lifecycle

One SQLite database in WAL mode holds workspaces, documents/versions, chunks,
FTS5 rows, embeddings, jobs, traces, cache entries, golden sets and index
revisions. Every row carries a workspace ID.

Index revisions move `building → ready → active → retired`. Candidate indexes
are snapshots; the active index is refreshed after ingestion and activation so
new documents stay searchable without mixing embedding spaces. Index IDs
include a UUID suffix (`index-v<revision>-<suffix>`) because `index_versions.id`
is globally unique across workspaces.

## Tests

```bash
python3 -m pytest                          # API + behavior suite (fake providers)
python3 tests/smoke_runner.py              # isolated routing + index-build smoke test
```

The pytest fixtures fake `backend.providers.embed_text`,
`backend.providers.provider_request` and `backend.runtime.EXECUTOR`, which are
the real call sites. They do not patch `backend.main` aliases.

`tests/retrieval_and_cache_checks.py` and `tests/test_secret_management.py`
are subprocess characterization suites and run standalone.
