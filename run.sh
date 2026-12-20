#!/usr/bin/env bash
# Kept for compatibility: run.sh and start-all.sh are now one script (start.sh).
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/start.sh" "$@"
