#!/usr/bin/env bash
# Local KnowledgeOS installer for Linux.
#
# Installs the Python backend into .venv, builds the Rust compute core when
# Cargo is available, builds the React UI, and creates a launcher in
# ~/.local/bin/localrag plus an application menu entry.
#
# Usage:
#   ./install.sh              # normal install
#   ./install.sh --no-rust    # skip the Rust extension (Python/NumPy fallback)
#   ./install.sh --no-frontend-build  # reuse an existing frontend/dist
set -euo pipefail
# Keep the virtual environment self-contained even when the shell exports a
# global PYTHONPATH (common with pip --user installs).
unset PYTHONPATH PYTHONHOME

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

BUILD_RUST=1
BUILD_FRONTEND=1
for arg in "$@"; do
  case "$arg" in
    --no-rust) BUILD_RUST=0 ;;
    --no-frontend-build) BUILD_FRONTEND=0 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

PYTHON_BIN="${PYTHON_BIN:-python3}"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  echo "python3 is required (Python 3.11 or newer)." >&2
  exit 1
fi
if ! "$PYTHON_BIN" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)'; then
  echo "Python 3.11 or newer is required; found $("$PYTHON_BIN" --version 2>&1)." >&2
  exit 1
fi

echo "[1/5] Creating virtual environment"
if [ ! -x .venv/bin/python ] || ! .venv/bin/python -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 12) else 1)' 2>/dev/null; then
  # Recreate a stale or wrong-version venv without touching data/.
  if [ -d .venv ]; then rm -rf .venv; fi
  "$PYTHON_BIN" -m venv .venv
fi
PY=".venv/bin/python"
"$PY" -m pip install --upgrade pip >/dev/null

echo "[2/5] Installing Python dependencies"
"$PY" -m pip install -r backend/requirements.txt

echo "[3/5] Building Rust compute core"
if [ "$BUILD_RUST" = 1 ] && command -v cargo >/dev/null 2>&1; then
  mkdir -p dist/rust
  rm -f dist/rust/localrag_core-*.whl
  if "$PY" -m pip install --quiet maturin \
    && "$PY" -m maturin build --release -m rust/localrag-core/Cargo.toml --out dist/rust \
    && "$PY" -m pip install --force-reinstall --no-deps dist/rust/localrag_core-*.whl \
    && "$PY" -c 'import localrag_core; print("Rust core:", localrag_core.__version__)'; then
    :
  else
    echo "WARNING: Rust core build failed; continuing with the NumPy fallback."
    echo "         Check 'rustup default stable' and a working C/C++ linker, then re-run ./install.sh."
  fi
elif [ "$BUILD_RUST" = 1 ]; then
  echo "Cargo not found: skipping the Rust core. The backend will use the NumPy fallback."
else
  echo "Skipped (--no-rust)."
fi

echo "[4/5] Building the web UI"
if [ "$BUILD_FRONTEND" = 1 ]; then
  if ! command -v npm >/dev/null 2>&1; then
    if [ -f frontend/dist/index.html ]; then
      echo "npm not found: using the existing frontend/dist build."
    else
      echo "npm is required to build the UI (Node.js 20 or newer)." >&2
      exit 1
    fi
  else
    pushd frontend >/dev/null
    if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
    npm run build
    popd >/dev/null
  fi
elif [ ! -f frontend/dist/index.html ]; then
  echo "frontend/dist is missing; run without --no-frontend-build." >&2
  exit 1
fi

echo "[5/5] Creating launcher"
mkdir -p "$HOME/.local/bin"
LAUNCHER="$HOME/.local/bin/localrag"
cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
# Launch Local KnowledgeOS (starts the server if needed and opens the browser).
exec "$ROOT/run.sh" "\$@"
EOF
chmod +x "$LAUNCHER"

mkdir -p "$HOME/.local/share/applications" "$HOME/.local/share/icons"
ICON="$HOME/.local/share/icons/localrag.png"
if [ -f "$ROOT/docs/assets/localrag.png" ]; then
  cp "$ROOT/docs/assets/localrag.png" "$ICON"
elif [ -f "$ROOT/docs/assets/Eco Knowledge Network Logo.png" ]; then
  cp "$ROOT/docs/assets/Eco Knowledge Network Logo.png" "$ICON"
fi
for desktop_dir in "$HOME/.local/share/applications" "$HOME/Desktop"; do
  [ -d "$desktop_dir" ] || continue
  cat > "$desktop_dir/localrag.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Local KnowledgeOS
Comment=Private, local-first knowledge workspace
Exec=$LAUNCHER
Path=$ROOT
Icon=$ICON
Terminal=true
StartupNotify=false
Categories=Office;
EOF
  chmod +x "$desktop_dir/localrag.desktop"
done
gio set "$HOME/.local/share/applications/localrag.desktop" metadata::trusted true 2>/dev/null || true
[ -f "$HOME/Desktop/localrag.desktop" ] && gio set "$HOME/Desktop/localrag.desktop" metadata::trusted true 2>/dev/null || true

echo
echo "Installed. Start with: localrag"
echo "Then open http://127.0.0.1:${KNOWLEDGEOS_PORT:-8000}"
echo "Optional: install Ollama and run 'ollama pull nomic-embed-text' for local embeddings."
echo "Optional OCR: install the 'tesseract' package for the fastest CPU path (RapidOCR is already installed)."
