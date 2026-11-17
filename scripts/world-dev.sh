#!/usr/bin/env bash
# Runs the World worktree's API and web app next to main's: API on :3001 and
# web on :5174, with the ports, database and Redis index of its own .env files
# (see apps/web/src/world/README.md).
set -euo pipefail
cd "$(dirname "$0")/.."
trap 'kill 0' EXIT
pnpm api dev &
pnpm web dev --port 5174 --strictPort &
wait
