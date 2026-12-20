#!/usr/bin/env bash
# Kept for compatibility: start-all.sh and run.sh are now one script (start.sh).
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/start.sh" "$@"
