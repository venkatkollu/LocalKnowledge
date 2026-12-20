#!/usr/bin/env bash
# Local KnowledgeOS single launcher (replaces run.sh + start-all.sh).
#
#   ./start.sh            start (or reuse) the app and open it in the browser
#   ./start.sh --no-open  start without opening the browser
#   ./start.sh --dev      run the Vite dev server instead of the built UI
#   ./start.sh stop       stop the app started by this script
#   ./start.sh status     show whether the app is running
#
# Production mode serves the built UI (frontend/dist) and the API from one
# port. The server is detached with nohup, so closing the terminal keeps it
# running and clicking the launcher again only opens the browser.
set -euo pipefail
unset PYTHONPATH PYTHONHOME

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

HOST="${KNOWLEDGEOS_HOST:-127.0.0.1}"
PORT="${KNOWLEDGEOS_PORT:-8000}"
DEV_PORT="${KNOWLEDGEOS_DEV_PORT:-5173}"
export KNOWLEDGEOS_DATA_DIR="${KNOWLEDGEOS_DATA_DIR:-$ROOT/data}"
export KNOWLEDGEOS_OLLAMA_BASE_URL="${KNOWLEDGEOS_OLLAMA_BASE_URL:-http://127.0.0.1:11434}"
export KNOWLEDGEOS_OLLAMA_EMBEDDING_MODEL="${KNOWLEDGEOS_OLLAMA_EMBEDDING_MODEL:-nomic-embed-text}"
export KNOWLEDGEOS_CORS_ORIGINS="${KNOWLEDGEOS_CORS_ORIGINS:-http://localhost:${PORT},http://127.0.0.1:${PORT},http://localhost:${DEV_PORT},http://127.0.0.1:${DEV_PORT}}"

STATE_DIR="$KNOWLEDGEOS_DATA_DIR"
mkdir -p "$STATE_DIR"
PID_FILE="$STATE_DIR/.localrag.pid"
VITE_PID_FILE="$STATE_DIR/.localrag-vite.pid"
OLLAMA_PID_FILE="$STATE_DIR/.localrag-ollama.pid"
LOG_FILE="$STATE_DIR/localrag.log"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; BLUE='\033[0;34m'; NC='\033[0m'
if [ ! -t 1 ]; then GREEN=''; YELLOW=''; RED=''; BLUE=''; NC=''; fi

is_up() {
  curl -fsS --max-time 1 "$1" >/dev/null 2>&1
}

pick_python() {
  local candidate
  for candidate in "$ROOT/.venv/bin/python" python3; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import uvicorn, fastapi' >/dev/null 2>&1; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

stop_app() {
  local stopped=0 pid
  for file in "$PID_FILE" "$VITE_PID_FILE" "$OLLAMA_PID_FILE"; do
    if [ -f "$file" ]; then
      pid="$(cat "$file" 2>/dev/null || true)"
      if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
        pkill -TERM -P "$pid" 2>/dev/null || true
        kill -TERM "$pid" 2>/dev/null || true
        stopped=1
      fi
      rm -f "$file"
    fi
  done
  if [ "$stopped" = 1 ]; then
    sleep 1
    echo -e "${GREEN}Stopped Local KnowledgeOS.${NC}"
  else
    echo "Local KnowledgeOS is not running from this script."
  fi
}

open_browser() {
  local url="$1"
  if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
    nohup xdg-open "$url" >/dev/null 2>&1 &
  fi
}

MODE="prod"
OPEN=1
ACTION="start"
for arg in "$@"; do
  case "$arg" in
    stop) ACTION="stop" ;;
    status) ACTION="status" ;;
    --dev) MODE="dev" ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

URL="http://127.0.0.1:${PORT}"
if [ "$MODE" = "dev" ]; then
  URL="http://127.0.0.1:${DEV_PORT}"
fi

if [ "$ACTION" = "status" ]; then
  if is_up "http://127.0.0.1:${PORT}/api/health"; then
    echo -e "${GREEN}Running:${NC} http://127.0.0.1:${PORT}  (log: $LOG_FILE)"
  else
    echo "Not running."
    exit 1
  fi
  exit 0
fi

if [ "$ACTION" = "stop" ]; then
  stop_app
  exit 0
fi

echo -e "${BLUE}Local KnowledgeOS${NC}"

# Already running? Just open it. This makes repeated clicks harmless.
if is_up "http://127.0.0.1:${PORT}/api/health"; then
  echo -e "${GREEN}Already running at${NC} http://127.0.0.1:${PORT}"
  if [ "$MODE" = "dev" ] && ! is_up "http://127.0.0.1:${DEV_PORT}/"; then
    echo "Dev server is not running; opening the built UI on port ${PORT} instead."
    MODE="prod"
    URL="http://127.0.0.1:${PORT}"
  elif [ "$MODE" = "dev" ]; then
    URL="http://127.0.0.1:${DEV_PORT}"
  fi
  if [ "$OPEN" = 1 ]; then open_browser "$URL"; fi
  exit 0
fi

PYTHON_BIN="$(pick_python)" || {
  echo -e "${RED}No Python with FastAPI and uvicorn found.${NC}" >&2
  echo "Run ./install.sh once, or install: python3 -m pip install -r backend/requirements.txt" >&2
  exit 1
}

# Build the UI once if the production bundle is missing.
if [ "$MODE" = "prod" ] && [ ! -f frontend/dist/index.html ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo -e "${RED}frontend/dist is missing and npm is not installed.${NC}" >&2
    exit 1
  fi
  echo -e "${YELLOW}Building the web UI (first run only)...${NC}"
  (cd frontend && { [ -f package-lock.json ] && npm ci --no-audit --no-fund || npm install --no-audit --no-fund; } && npm run build)
fi

# Start Ollama if installed and not running. Do not block on model pulls here;
# the backend pulls its embedding model in the background on first use.
if command -v ollama >/dev/null 2>&1 && ! is_up "http://127.0.0.1:11434/api/tags"; then
  echo -e "${YELLOW}Starting Ollama...${NC}"
  nohup ollama serve >>"$LOG_FILE" 2>&1 </dev/null &
  echo $! > "$OLLAMA_PID_FILE"
  for _ in $(seq 1 10); do
    is_up "http://127.0.0.1:11434/api/tags" && break
    sleep 0.5
  done
fi

echo -e "${YELLOW}Starting server on port ${PORT}...${NC}"
nohup "$PYTHON_BIN" -m uvicorn backend.main:app \
  --app-dir "$ROOT" --host "$HOST" --port "$PORT" \
  >>"$LOG_FILE" 2>&1 </dev/null &
BACKEND_PID=$!
echo "$BACKEND_PID" > "$PID_FILE"

ready=0
for _ in $(seq 1 60); do
  if is_up "http://127.0.0.1:${PORT}/api/health"; then ready=1; break; fi
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then break; fi
  sleep 0.5
done
if [ "$ready" != 1 ]; then
  echo -e "${RED}The server did not start. Last log lines:${NC}" >&2
  tail -n 20 "$LOG_FILE" >&2 || true
  rm -f "$PID_FILE"
  exit 1
fi

if [ "$MODE" = "dev" ]; then
  if command -v npm >/dev/null 2>&1 && [ -d frontend/node_modules ]; then
    echo -e "${YELLOW}Starting Vite dev server on port ${DEV_PORT}...${NC}"
    (cd frontend && nohup npm run dev -- --host 127.0.0.1 --port "$DEV_PORT" >>"$LOG_FILE" 2>&1 </dev/null & echo $! > "$VITE_PID_FILE")
    for _ in $(seq 1 30); do
      is_up "http://127.0.0.1:${DEV_PORT}/" && break
      sleep 0.5
    done
  else
    echo "Dev dependencies missing; using the built UI on port ${PORT}."
    MODE="prod"
    URL="http://127.0.0.1:${PORT}"
  fi
fi

echo
echo -e "${GREEN}Local KnowledgeOS is running:${NC} $URL"
echo "Log: $LOG_FILE"
echo "Stop with: ./start.sh stop"
if [ "$OPEN" = 1 ]; then
  open_browser "$URL"
fi
