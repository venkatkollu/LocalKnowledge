# Local KnowledgeOS

**Private, local-first RAG workspace** — ingest private documents, build inspectable
indexes, and ask grounded questions with citations. Originals, metadata, lexical
search, vectors, traces, and the answer cache stay local by default; remote
OpenAI-compatible providers are optional.

![React + Vite](https://img.shields.io/badge/React_%2B_Vite-146478?style=flat-square)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square)
![SQLite FTS5](https://img.shields.io/badge/SQLite_%2B_FTS5-6b7280?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-Ready-2496ed?style=flat-square)
![Local-first](https://img.shields.io/badge/Local--First-Private_by_Default-4f9361?style=flat-square)

![Architecture](docs/assets/architecture.png)

[Installation](#installation) · [Architecture](#architecture) · [Configuration](#configuration) · [Repository structure](#repository-structure)

> Local KnowledgeOS is a self-hosted knowledge workspace for indexing private documents and asking evidence-backed questions.

---

## Highlights

- **Productivity workspace.** A shared shell adds a **Dashboard** (quick capture, today's agenda, recent notes, focus and habit stats), **Notes** (markdown editor with tags, colors, pin, preview and autosave), **Tasks** (due dates, priorities, filter groups), a weekly **Calendar** of tasks and focus sessions, a Pomodoro **Focus timer** with session log, and **Habits** with 7-day check-ins and streaks. Press **Ctrl/⌘ K** for the command palette and **G** then **D/N/T/C/F/H/K/A** to jump between pages. Everything persists in the same local SQLite database.
- **Folders and exam-paper tools.** Notebook-style folders group documents; folder-scoped chat, folder and workspace overviews, drag-and-drop uploads, automatic exam metadata (subject, semester, year, paper type), extracted questions and cross-paper synthesis use the same UI style.
- **Local document ingestion** for Markdown, text, PDF, Word, Excel, PowerPoint, CSV, source code, JSON, YAML, SQL, HTML, CSS, XML, logs, images (OCR), local folders, and shallow HTTPS Git clones. Scanned PDF pages fall back to OCR when tesseract and poppler are installed. <br><img src="docs/screenshots/doc-ingestion.png" width="200" alt="Document ingestion interface">
- **Hybrid retrieval** combining SQLite FTS5/BM25, dense cosine similarity, reciprocal-rank fusion, and a local reranking heuristic. Retrieval is scoped to the active index and to document/filename/extension filters before scoring.
- **Graph RAG and selectable retrieval modes.** Ingestion extracts entities (models, acronyms, techniques, topics) and co-occurrence relations into local SQLite tables. Each question can use `auto`, `hybrid`, `graph`, or `hybrid_graph`; the UI has a retrieval-mode selector next to the prompt. Graph-only queries skip the embedding call entirely.
- **Fast document reading.** PDF text comes from PyMuPDF instead of per-page pypdf parsing; scanned pages render once and OCR in parallel with Tesseract, or with RapidOCR (bundled PP-OCRv6 small ONNX models) when Tesseract is absent. Measured on this repo: 3-page scanned PDF 46.36s → 3.2s; 17-page text PDF 1.16s → 0.15s.
- **Rust compute core.** A small PyO3 extension (`rust/localrag-core`) decodes embeddings and computes cosine similarity and token overlap in Rust. On the 1,793-chunk workspace, hybrid retrieval fell from 377ms to 81ms (4.7x); NumPy/regex fallbacks keep the app working without Rust.
- **Batched embeddings.** Ingestion and index builds embed up to 32 chunks per provider request instead of one request per chunk (with automatic per-text fallback for older servers).
- **Grounded streaming answers** with citations, evidence-quality metadata, trace IDs, and thumbs-up/down feedback. Answers are split into claims and verified against their citations; citations are marked verified or unverified.
- **Prompt-injection guard** that redacts instruction-like markers from retrieved evidence and wraps it in `<evidence>` delimiters before the provider request.
- **Inspectable chunking** with configurable chunk size and overlap, typed chunks (text, heading, table, figure, list, code, equation), page numbers, section titles, character offsets, line ranges, token counts, SHA-256 deduplication, and version history. <br><img src="docs/screenshots/docs-chunks.png" width="300" alt="Document chunks interface">
- **Blue-green indexes** that can be created, built, validated, evaluated, activated, and rolled back without interrupting the active revision. Builds materialize per-index membership and embeddings; the active index tracks the live corpus so new documents stay searchable without mixing embedding spaces.
- **Local embeddings** through Ollama (`nomic-embed-text` by default), with optional OpenAI-compatible embedding or generation profiles.
- **Evaluation and observability** with Recall@100, nDCG@10, MRR@10, traces, latency percentiles, stage timings, query outcomes, and storage metrics.
- **Performance** UI <br><img src="docs/screenshots/performance.png" width="300" alt="Performance interface">
- **Catalog graph** that projects documents, versions, and chunks into an interactive node-link view. Documents are grouped by version and colored by chunk type; chunks load on demand per document so the view stays fast on large workspaces.
- **Conversation history** for follow-up questions. The client sends the last few turns and the backend resolves anaphora ("explain that in simple terms", "why?") against the previous grounded answer instead of searching the follow-up as a standalone query.
- **Workspace isolation** on every persistent row, optional bearer authentication, encrypted provider keys, and a Docker Compose deployment.
- **Document ingestion UI** <br><img src="docs/screenshots/doc-ingestion.png" width="200" alt="Document ingestion interface">

## Hybrid + Graph RAG modes

| Mode | What it does |
| --- | --- |
| `auto` (default) | Hybrid FTS5/dense search; adds entity-graph candidates when question entities match the workspace graph |
| `hybrid` | Keyword BM25 + dense vectors + RRF only |
| `graph` | Entity matching → one-hop relation expansion → entity-linked chunks; no embedding call |
| `hybrid_graph` | Both retrievers run and are fused by reciprocal rank and blended rerank scores |

The entity graph is built automatically during ingestion, deleted with its document, and backfilled once at startup for existing workspaces. Rebuild it on demand with `POST /api/graphrag/rebuild`; inspect counts and top entities with `GET /api/graphrag/stats`. Cache keys include the retrieval mode, so answers from different modes never mix.

## Fast OCR and PDF reading

PDFs are read with PyMuPDF; pages with fewer than `KNOWLEDGEOS_OCR_MIN_CHARS` non-space characters are rendered once at `KNOWLEDGEOS_OCR_DPI` (default 150) and OCR'd in parallel (`KNOWLEDGEOS_OCR_WORKERS`, default up to 4). Engine order for `KNOWLEDGEOS_OCR_ENGINE=auto` is Tesseract (fastest measured CPU path) → RapidOCR (PP-OCRv6 small models, pip-installed, no system binary, works on Windows) → none. Set `KNOWLEDGEOS_OCR_ENGINE=tesseract|rapidocr|none` to force one. Images use the same engines.

## Rust core

`rust/localrag-core` is a PyO3 extension (abi3, Python ≥ 3.9) exporting `cosine_json` and `lexical_overlap`. `backend/fastcore.py` imports it as `localrag_core` and falls back to NumPy or pure Python when it is not installed. The Linux and Windows installers build it automatically when Cargo is present. Standalone installs serve the built UI from FastAPI on the same port as the API.

## Catalog graph

The **Graph** view projects the workspace catalog into an interactive node-link map. Documents are grouped by version and colored by chunk type (text, heading, table, figure, list, code, equation), so you can see at a glance how a corpus is structured and where each chunk type lives.

- Nodes are laid out with a force-directed simulation; pan, zoom, and drag are supported.
- Click a document node to load its chunks (capped at 500 per document) and inspect each chunk's ordinal, type, page, section, symbol, line range, token count, and excerpt.
- The graph is read-only and workspace-scoped, like every other view; it queries `GET /api/graph` behind the same authentication as the rest of the API.

## Product preview

<div align="center">
<table>
<tr>
<td align="center" width="50%"><strong>Ask Knowledge</strong><br><img src="docs/screenshots/working-query.png" width="100%" alt="Ask Knowledge interface"></td>
<td align="center" width="50%"><strong>Workspace dashboard</strong><br><img src="docs/screenshots/dashboard.png" width="100%" alt="Dashboard interface"></td>
</tr>
<tr>
<td align="center" width="50%"><strong>Activity</strong><br><img src="docs/screenshots/activity.png" width="100%" alt="Activity interface"></td>
<td align="center" width="50%"><strong>Performance</strong><br><img src="docs/screenshots/performance.png" width="100%" alt="Performance interface"></td>
</tr>
<tr>
<td align="center" width="50%"><strong>Sync Queue</strong><br><img src="docs/screenshots/sync-queue.png" width="100%" alt="Sync queue interface"></td>
<td align="center" width="50%"><strong>Evaluation</strong><br><img src="docs/screenshots/evaluation.png" width="100%" alt="Evaluation interface"></td>
</tr>
</table>
</div>

## Project status

- **Current:** Local-first ingestion, hybrid retrieval, streaming answers, workspace-scoped storage, and index lifecycle management are implemented. Retrieval is scoped to the active index, cache keys include index, filters, intent, top_k, generation model and embedding space, and answers are claim-verified against their citations.
- **Runtime:** The frontend builds successfully with Vite; the FastAPI health endpoint reports SQLite/FTS5 availability and the configured embedding provider.
- **Embedding modes:** Ollama is the default path. A deterministic hash fallback is available only for isolated offline smoke tests.
- **Deployment:** Docker Compose includes the web UI, API, and Ollama model service, with an optional NVIDIA GPU override.
- **Cache:** Exact composite cache hits are always on. Near-duplicate semantic reuse is opt-in via `KNOWLEDGEOS_CACHE_SEMANTIC_ENABLED=true`.
- **Verification:** Claim-level NLI verification uses `sentence-transformers` when installed, otherwise a deterministic lexical entailment fallback. Disable with `KNOWLEDGEOS_NLI_ENABLED=false`.

<details>
  <summary><strong>🔄 Ingestion flow</strong></summary>

```mermaid
flowchart LR
  S[File • folder • HTTPS Git] --> P[Parse]
  P --> ST[Structure]
  ST --> C[Chunk\n1200 chars / 180 overlap]
  C --> X[Contextualize]
  X --> E[Embed\nOllama by default]
  E --> I[Index\nSQLite + FTS5 + vectors]
  I --> V[Validate]
  V --> R[Ready for\nsync / activation]
```

Each job exposes stage progress across parsing, structure, chunking, contextualizing, embedding, indexing, and validation. Changed files are deduplicated by SHA-256 and stored as new document versions.

</details>

<details>
  <summary><strong>🔎 Query and answer flow</strong></summary>

```mermaid
flowchart LR
  Q[Question] --> RT[Route intent]
  RT --> CC{Semantic cache\nwithin threshold?}
  CC -- hit --> A[Stream cached\nanswer + citations]
  CC -- miss --> L[FTS5 / BM25]
  CC -- miss --> D[Dense cosine scan]
  L --> F[RRF fusion]
  D --> F
  F --> RR[Local rerank heuristic]
  RR --> EG{Evidence gate}
  EG -- insufficient --> AB[Abstain safely]
  EG -- sufficient --> GEN[Generate grounded answer]
  GEN --> V[Verify claims\nagainst citations]
  V --> A
```

The evidence gate can abstain when retrieved context is too weak. Answers are split into claims and verified against their citations; unsupported answers are downgraded to uncertain. Successful answers stream citations and persist trace metadata for inspection and feedback.

</details>

<details>
  <summary><strong>📚 Index lifecycle</strong></summary>

```text
create → build → validate → evaluate → activate
                                  └── failed gate: remain inactive
active → rollback → previous validated revision
```

Candidate revisions are evaluated before activation. The active revision remains isolated so a build or rollback does not interrupt current queries.

</details>

## Table of Contents

- [Installation](#-installation)
  - [Docker Compose](#docker-compose-recommended)
  - [Local development](#local-development)
  - [Offline smoke test](#offline-smoke-test)
- [Usage](#-usage)
- [Catalog graph](#-catalog-graph)
- [Architecture](#-architecture)
- [Configuration](#-configuration)
- [Repository structure](#-repository-structure)
- [Development checks](#-development-checks)
- [Security notes](#-security-notes)
- [License](#-license)

## Installation

### One-command install (Linux / Windows)

Linux (Python 3.11+, Node.js 20+; optional Cargo for the Rust core, Ollama for embeddings):

```bash
./install.sh
localrag            # starts API + built UI on http://127.0.0.1:8000
```

Windows (PowerShell 5+; optional Rust from rustup.rs, Node.js 20+):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
localrag            # or the Start Menu shortcut "Local KnowledgeOS"
```

The installers create `.venv`, install `backend/requirements.txt`, build and install the Rust core when Cargo is available, build `frontend/dist`, and add a launcher (`~/.local/bin/localrag` + Desktop and application menu entries on Linux, `%USERPROFILE%\bin\localrag.cmd` + Desktop and Start Menu shortcuts on Windows). Use `--no-rust` / `-NoRust` to skip the Rust build. On Windows, OCR uses RapidOCR with no extra binary; install Ollama from ollama.com for local embeddings.

Without installing, you can also double-click the launcher in this folder: `LocalKnowledgeOS.desktop` on Linux (choose **Allow Launching** if the file manager asks) or `LocalKnowledgeOS.cmd` on Windows. On first start, grant execute permission to the desktop file with `chmod +x LocalKnowledgeOS.desktop`. Each click starts the app if needed and opens it in your browser.

### Docker Compose (recommended)

Requirements: Docker Engine with the Compose plugin.

```bash
cp .env.docker.example .env
docker compose -f docker/docker-compose.yml up --build -d
```

Open [http://localhost:8080](http://localhost:8080). The first start pulls the configured embedding model into the `ollama-models` volume.

```bash
# Check service health
docker compose ps

# Follow model and API startup
docker compose logs -f ollama-pull backend

# Stop services but preserve data and models
docker compose down

# Remove services, data, and model volumes
docker compose down -v
```

For NVIDIA GPU inference:

```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.gpu.yml up --build -d
```

### Local development

Fastest start: `./run.sh` starts Ollama (if installed), the backend on http://127.0.0.1:8000, and the frontend on http://127.0.0.1:5173, and opens the browser. Run it again to reuse the running app; `./run.sh stop` stops both servers, and `./run.sh status` shows what is running. `./run.sh --prod` serves the built UI and the API from one port (8000). On Linux, double-click `LocalKnowledgeOS.desktop`; on Windows, double-click `LocalKnowledgeOS.cmd` (or run `.\run.ps1`). Both start the app and open the browser.

Requirements: Node.js 22+, npm, Python 3.11+, and Ollama for local embeddings. Image and scanned-PDF OCR additionally require the `tesseract` binary (and `poppler` for PDF rendering); without them those files index with no extracted text.

```bash
# Terminal 1 — backend
python3 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
sh backend/setup_ollama.sh
./backend/run.sh

# Terminal 2 — frontend
cd frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Vite proxies `/api` to `http://127.0.0.1:8000`.

### Offline smoke test

Use the deterministic hash embedding fallback when Ollama is not available. It is intended for tests and local UI verification, not production retrieval quality.

```bash
KNOWLEDGEOS_ALLOW_HASH_EMBEDDING_FALLBACK=true \
KNOWLEDGEOS_OLLAMA_AUTO_START=false \
KNOWLEDGEOS_OLLAMA_AUTO_PULL=false \
./backend/run.sh
```

## Usage

1. Open **Documents** and add files, a local folder, or a shallow HTTPS Git repository.
2. Watch the sync queue as content moves through parsing, chunking, embedding, indexing, and validation.
3. Open **Indexes** to create and build a candidate revision, then validate and activate it.
4. Ask a question from **Ask Knowledge**. Answers stream with citations and evidence metadata.
5. Open **Dashboard**, **Notes**, **Tasks**, **Calendar**, **Focus timer**, and **Habits** to plan work alongside your documents. Notes and tasks can be captured from the dashboard in one line (`/t ` or `todo:` adds a task for today).
6. Use **Activity**, **Performance**, and **Evaluations** to inspect traces, latency, retrieval quality, and feedback.
- **Sync queue** to watch content move through parsing, chunking, embedding, indexing, and validation.
- **Doc ingestion** to add files, a local folder, or a shallow HTTPS Git repository.
7. Configure local or OpenAI-compatible generation and embedding providers from **Settings → Models**.

## Architecture

The hand-drawn architecture diagram at the top of this README is the primary visual. An editable Mermaid reference is also available at [`docs/architecture.mmd`](./docs/architecture.mmd).

### Frontend

The React/Vite application provides the workspace shell, chat experience, document grid, sync progress, index lifecycle screens, model profiles, telemetry views, and responsive navigation. Typed API clients live under [`src/api`](./src/api).

<div align="center">
  <p><strong>Ask Knowledge UI</strong></p>
  <img src="docs/screenshots/working-query.png" width="800" alt="Local KnowledgeOS Ask Knowledge UI">
</div>

### Backend

The FastAPI service is assembled in [`backend/main.py`](./backend/main.py). It only creates the app, installs CORS and lifespan, and mounts the routers in [`backend/api`](./backend/api) — chat, documents, graph, indexes, models, evaluations, and system. Domain behavior is split into focused modules under [`backend/`](./backend): authentication, parsing and ingestion, structure-aware chunking, provider transport, FTS5/dense retrieval, query routing, the answer pipeline, caching, claim verification, and the index lifecycle. See [`backend/ARCHITECTURE.md`](./backend/ARCHITECTURE.md) for the dependency rules and request flow.

### Conversation history

Chat requests now carry an optional `history` list of previous turns (oldest first, up to 12). The answer pipeline keeps the last few turns, whitespace-collapses and trims them, and reuses the previous grounded answer when a follow-up is anaphoric ("explain that in simple terms", "why?", "tell me more"). A follow-up that names a file is treated as self-contained and is not blended with the previous question.

### Local data plane

SQLite runs in WAL mode and stores metadata, jobs, chunks, FTS5 records, vectors, traces, cache entries, and index revisions. Immutable uploaded or synchronized originals live under `data/files/<workspace>`. The adapter boundary leaves room for PostgreSQL, pgvector/Qdrant, S3/MinIO, or Redis in a larger deployment.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `KNOWLEDGEOS_DATA_DIR` | `data` | SQLite database, originals, and generated secrets |
| `KNOWLEDGEOS_OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama endpoint |
| `KNOWLEDGEOS_OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text` | Local embedding model |
| `KNOWLEDGEOS_MAX_ANSWER_TOKENS` | `1024` | Generation output limit |
| `KNOWLEDGEOS_ABSTAIN_THRESHOLD` | `0.35` | Minimum evidence score before answering |
| `KNOWLEDGEOS_LLM_METADATA` | `auto` | LLM refinement of exam-paper metadata (`off` disables) |
| `KNOWLEDGEOS_SYNTHESIS_CONTEXT_CHARS` | `18000` | Evidence budget for cross-paper synthesis |
| `KNOWLEDGEOS_SYNTHESIS_MAX_DOCS` | `80` | Maximum documents considered by synthesis |
| `KNOWLEDGEOS_SYNTHESIS_ANSWER_TOKENS` | `2048` | Output limit for synthesis answers |
| `KNOWLEDGEOS_ROUTER_LLM` | `auto` | Enable the LLM routing fallback |
| `KNOWLEDGEOS_WORKERS` | `4` | Ingestion thread-pool size |
| `KNOWLEDGEOS_ALLOW_ANONYMOUS` | `true` | Allow local requests without bearer auth |
| `KNOWLEDGEOS_AUTH_SECRET` | generated at `data/.auth_secret` | HMAC key for bearer tokens |
| `KNOWLEDGEOS_ENCRYPTION_KEY` | generated at `data/.encryption_key` | Fernet key for provider API keys |
| `KNOWLEDGEOS_CHUNK_SIZE` | `1200` | Target chunk size in characters |
| `KNOWLEDGEOS_CHUNK_OVERLAP` | `180` | Overlap between adjacent chunks |
| `KNOWLEDGEOS_CACHE_TTL_SECONDS` | `604800` | Exact-cache answer lifetime |
| `KNOWLEDGEOS_CACHE_SEMANTIC_ENABLED` | `false` | Near-duplicate cache reuse |
| `KNOWLEDGEOS_CACHE_SIMILARITY` | `0.92` | Semantic cache similarity threshold |
| `KNOWLEDGEOS_CACHE_DISABLED_DURING_EVAL` | `true` | Disable cache during golden-set runs |
| `KNOWLEDGEOS_NLI_ENABLED` | `true` | Claim-level citation verification |
| `KNOWLEDGEOS_NLI_THRESHOLD` | `0.5` | Entailment threshold for a supported claim |
| `KNOWLEDGEOS_NLI_MODEL` | `cross-encoder/nli-deberta-v3-small` | NLI cross-encoder model |
| `KNOWLEDGEOS_PROMPT_INJECTION_GUARD` | `true` | Redact instruction-like markers in evidence |
| `KNOWLEDGEOS_MAX_UPLOAD_BYTES` | `536870912` | Single-upload size limit |
| `KNOWLEDGEOS_MAX_EXTRACTED_BYTES` | `67108864` | Bytes read from a document before chunking |
| `KNOWLEDGEOS_DENSE_SCAN_LIMIT` | `50000` | Max chunks scanned for cosine similarity |
| `KNOWLEDGEOS_EMBED_BATCH_SIZE` | `32` | Chunks per embedding request during ingestion/index builds |
| `KNOWLEDGEOS_OCR_ENGINE` | `auto` | `auto`, `tesseract`, `rapidocr`, or `none` |
| `KNOWLEDGEOS_OCR_DPI` | `150` | Render DPI for OCR of scanned PDF pages |
| `KNOWLEDGEOS_OCR_WORKERS` | CPU count (max 4) | Parallel Tesseract workers |
| `KNOWLEDGEOS_OCR_MIN_CHARS` | `16` | Pages with fewer non-space chars are OCR'd |
| `KNOWLEDGEOS_OCR_LANG` | `eng` | Tesseract language(s) |
| `VITE_KNOWLEDGEOS_API_URL` | empty | Optional frontend API origin |
| `GET /v1/models` | — | OpenAI-compatible model list (returns configured generation model) |

Both secrets also accept `KNOWLEDGEOS_AUTH_SECRET_FILE` and `KNOWLEDGEOS_ENCRYPTION_KEY_FILE` for Docker or Kubernetes secret mounts. On first run, the backend generates random persistent values under `data/` with mode `600`; `data/` itself is mode `700`. Existing provider keys that were encrypted with the older key derived from the auth secret are re-encrypted automatically on startup after a private database snapshot is written to `data/backups/`. The snapshot's provider tokens are rewritten with the dedicated key as well.

See [`.env.example`](./.env.example) and [`.env.docker.example`](./.env.docker.example) for the full configuration surface.

## Repository structure

```text
.
├── backend/
│   ├── main.py                 # Thin FastAPI app assembler (+ built UI static mount)
│   ├── api/                    # Resource routers (chat, documents, folders, notes, tasks, focus, habits, workspace, graph, indexes, models, evaluations, system)
│   ├── notes.py, tasks.py      # Productivity workspace domains
│   ├── focus.py, habits.py, streaks.py, workspace.py
│   ├── folders.py              # Notebook folders, scoped documents and overviews
│   ├── metadata_extract.py     # Exam-paper metadata and question extraction
│   ├── graphrag.py             # Entity extraction, graph storage, Graph RAG retrieval + fusion
│   ├── fastcore.py             # Rust core loader with NumPy/Python fallbacks
│   ├── ocr.py                  # Tesseract / RapidOCR adapters
│   ├── config.py, db.py, …     # Domain modules (see backend/ARCHITECTURE.md)
│   ├── requirements.txt        # Python dependencies
│   └── run.sh                  # Backend-only launcher (manual use)
├── rust/localrag-core/         # PyO3 compute core (cosine + lexical scoring)
├── run.sh                      # Single launcher for Linux (dev + prod)
├── run.ps1                     # Windows launcher (built UI + API)
├── LocalKnowledgeOS.desktop    # Linux clickable launcher
├── LocalKnowledgeOS.cmd        # Windows clickable launcher
├── install.sh                  # Linux installer + launcher
├── install.ps1                 # Windows installer + launcher/shortcut
├── frontend/
│   ├── src/
│   │   ├── api/                    # Typed API clients and domain types
│   │   ├── components/             # Chat, documents, indexes, shell, and UI primitives
│   │   │   └── graph/              # Catalog graph canvas, inspector, and selection types
│   │   ├── pages/                  # Workspace routes (Ask, Dashboard, Notes, Tasks, Calendar, Focus, Habits, Folders, Documents, Graph, …)
│   │   └── hooks/                  # Health, documents, auth, and telemetry
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── docs/
│   ├── architecture.mmd       # Editable text-based architecture reference
│   ├── assets/
│   │   ├── architecture.png       # Primary hand-drawn architecture visual
│   │   └── Eco Knowledge Network Logo.png
│   └── screenshots/            # Runtime UI screenshots
├── tests/                      # pytest behavior suite + standalone checks
├── docker/
│   ├── Dockerfile              # Frontend build (multi-stage)
│   ├── docker-compose.yml      # CPU Compose stack
│   └── docker-compose.gpu.yml  # Optional NVIDIA GPU override
└── .dockerignore
```

## Development checks

```bash
python3 -m pip install -r backend/requirements-dev.txt

cd frontend && npm run build && npm run lint
cd ../backend && python3 -m py_compile main.py
cd .. && python3 -m pytest
python3 tests/smoke_runner.py
```

The pytest suite fakes the provider and executor call sites so it does not need Ollama. `tests/test_secret_management.py` and `tests/retrieval_and_cache_checks.py` are standalone subprocess characterization suites.

## Security notes

- On first run without explicit variables, the backend generates random persistent secrets in `data/.auth_secret` and `data/.encryption_key` (mode `600`). Back them up with the database; losing the encryption key makes stored provider keys unrecoverable.
- Set `KNOWLEDGEOS_ALLOW_ANONYMOUS=false` and a strong `KNOWLEDGEOS_AUTH_SECRET` outside local development. The backend refuses to start with the known development default when anonymous access is disabled.
- Set and back up an explicit `KNOWLEDGEOS_ENCRYPTION_KEY` if you manage secrets centrally. Changing it makes existing provider keys undecryptable.
- Provider keys encrypted by older builds with the auth-secret-derived key are migrated on startup. A snapshot is written to `data/backups/` before re-encryption, and keys that cannot be decrypted are reported instead of being silently replaced.
- Keep the API behind TLS and a private network when exposing the UI beyond localhost.
- Restrict `KNOWLEDGEOS_CORS_ORIGINS` to the real frontend origin.
- Do not commit `.env`, `data/`, SQLite files, generated secrets, or provider keys.
- Keep `KNOWLEDGEOS_ALLOW_HASH_EMBEDDING_FALLBACK=false` in production.

## Author

Sole author and contributor: [Kollu Venkat](https://github.com/venkatkollu) (`venkatkollu`).

## License

See the repository for the current license and contribution terms.
