#!/usr/bin/env bash
# Builds the app in demo mode, serves it with `vite preview`, and runs every E2E
# script against it (each in a fresh browser). Usage: npm run e2e [-- name ...]
# Needs Chromium for Playwright: `npx playwright install chromium` once.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PORT="${E2E_PORT:-4173}"
export E2E_BASE="http://localhost:$PORT/"

# Demo mode: no Supabase settings reach the build, whatever .env.local holds.
VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= VITE_MEDIA_URL= npx vite build --logLevel warn
npx vite preview --port "$PORT" --strictPort > "${TMPDIR:-/tmp}/kokohub-preview.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -fs -o /dev/null "$E2E_BASE" && break; sleep 0.2; done

names=("$@")
[ ${#names[@]} -gt 0 ] || names=(smoke flows billing annual certs pajsk digest progress)
failed=()
for n in "${names[@]}"; do
  echo "── e2e/$n"
  if ! node "e2e/$n.cjs"; then failed+=("$n"); fi
done
if [ ${#failed[@]} -gt 0 ]; then echo "E2E FAILED: ${failed[*]}" >&2; exit 1; fi
echo "E2E ok: ${names[*]}"
