# Quick Start Guide

## 🚀 Easiest Way (local, no Docker)

```bash
./run.sh
```

One script starts Ollama (if installed), the backend on http://127.0.0.1:8000, and the frontend on http://127.0.0.1:5173, then opens the frontend in your browser. Run it again to just reopen the app; `./run.sh stop` stops both servers, and `./run.sh status` shows what is running. `./run.sh --prod` serves the built UI and the API from one port (8000) instead.

You can also click a launcher instead of typing:

- **Linux:** double-click `LocalKnowledgeOS.desktop` in this folder (choose **Allow Launching** if the file manager asks). Run `chmod +x LocalKnowledgeOS.desktop` once if needed.
- **Windows:** double-click `LocalKnowledgeOS.cmd` in this folder. It runs `run.ps1`, starts the server, and opens the browser.
- After `./install.sh` or `install.ps1`, the **Local KnowledgeOS** icons are also on the Desktop and in the application menu / Start Menu.

### Docker

```bash
cd docker
docker compose up --build
```

Then open http://localhost:8080

---

## 🛠️ Manual Start (3 terminals)

### Terminal 1 - Ollama
```bash
ollama serve
ollama pull nomic-embed-text  # embeddings model
```

### Terminal 2 - Backend (from the repository root)
```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements.txt
./backend/run.sh
```

### Terminal 3 - Frontend
```bash
cd frontend
npm install
npm run dev
```

---

## 🎯 Quick Start Script

One script runs from the repository root:

```bash
./run.sh            # start backend (8000) + frontend (5173) and open the browser
./run.sh --no-open  # start both servers without opening the browser
./run.sh --prod     # serve the built UI and the API from port 8000 only
./run.sh status     # show whether the backend and frontend are running
./run.sh stop       # stop the backend and frontend
```


---

## 🎨 After Starting

1. **Open**: http://localhost:5173 (frontend)
2. Go to **Documents** → Add files
3. Go to **Indexes** → Create + Build
4. Go to **Ask Knowledge** → Ask questions

---

## 🔧 Troubleshooting

**Ollama not responding?**
```bash
curl http://localhost:11434/api/tags
ollama pull nomic-embed-text
```

**Backend errors?** Run from the repository root so the package imports resolve:
```bash
python3 -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

**Frontend errors?**
```bash
cd frontend
npm run dev  # Check console for errors
```

---

## 📁 Project Structure

```
📁 local-knowledgeos/
├── 📁 backend/              # Python FastAPI server
│   ├── main.py              # App assembly (routers, CORS, lifespan)
│   ├── api/                 # Resource routers
│   ├── config.py, db.py, …  # Domain modules
│   └── run.sh               # Backend launcher
├── 📁 frontend/             # React/Vite UI
│   └── src/
├── 📁 docker/               # Docker compose
├── 📄 run.sh                # Single launcher for Linux: backend + frontend
├── 📄 run.ps1               # Windows launcher: built UI + API
├── 📄 LocalKnowledgeOS.desktop  # Linux clickable launcher
├── 📄 LocalKnowledgeOS.cmd      # Windows clickable launcher
└── 📄 START.md              # This file
```

---

## 🎯 Module Architecture

The backend engine is split into cohesive modules under `backend/`:

| Module | Purpose |
|--------|---------|
| `config.py` | Environment constants and validated `Settings` |
| `db.py` | SQLite schema, migrations, connections and backups |
| `security.py` | Secret files, file permissions and Fernet helpers |
| `auth.py` | Workspace principals and bearer authentication |
| `parsing.py` | PDF/DOCX/XLSX/PPTX/CSV/HTML/image extraction |
| `chunking.py` | Structure-aware chunk metadata over `utils.split_chunks` |
| `ingestion.py` | Uploads, job queue and the ingestion pipeline |
| `providers.py` | Provider profiles, embeddings and generation transport |
| `retrieval.py` | Catalog filters and hybrid FTS5/dense retrieval |
| `routing.py` | Rules, classifier and optional LLM query routing |
| `verification.py` | Claim splitting and lexical entailment |
| `cache.py` | Answer cache identity, lookup and storage |
| `indexes.py` | Index build/validate/evaluate/activate/rollback |
| `answering.py` | Metadata, conversational, synthesis and grounded answers |
| `folders.py`, `metadata_extract.py` | Folder notebooks, scoped overviews and exam-paper metadata |
| `notes.py`, `tasks.py` | Notes and task domains (workspace-scoped CRUD) |
| `focus.py`, `habits.py`, `streaks.py` | Focus sessions, habit check-ins and streak calculation |
| `workspace.py` | One-call dashboard summary |
| `api/` | Thin HTTP routers grouped by resource |

See `backend/ARCHITECTURE.md` for dependency rules and the request flow.
