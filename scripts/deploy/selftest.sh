#!/usr/bin/env bash
# Proves scripts/deploy/smoke.sh and the app's hosting config: builds the app for
# stand-in servers, serves dist/ with Cloudflare's own runtime (wrangler dev, so
# dist/_headers is applied exactly as in production), and checks that the smoke test
# passes a good deployment and fails a leaking database or a wrong build. No account.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
export WRANGLER_SEND_METRICS=false
TMP="$(mktemp -d)"
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$TMP"; }
trap cleanup EXIT
fail() { echo "deploy selftest: FAIL — $*" >&2; exit 1; }
A=http://127.0.0.1:8801 D=http://127.0.0.1:8802 M=http://127.0.0.1:8803

VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= VITE_FUNCTIONS_URL= VITE_AUTH_URL=$A VITE_DB_REST_URL=$D VITE_MEDIA_URL=$M \
  npx vite build --logLevel error
npx -y "${WRANGLER:-wrangler@4.176.0}" dev --port 8800 --ip 127.0.0.1 >"$TMP/dev.log" 2>&1 & pids+=($!)
mock() { MODE="$1" node scripts/deploy/selftest-mock.cjs & pids+=($!); sleep 0.5; }
for _ in $(seq 90); do curl -fs -o /dev/null http://127.0.0.1:8800/ && break; sleep 1; done
curl -fs -o /dev/null http://127.0.0.1:8800/ || { tail -20 "$TMP/dev.log"; fail "wrangler dev did not start"; }

smoke() { APP_URL=http://127.0.0.1:8800 AUTH_URL="$1" DB_REST_URL=$D MEDIA_URL=$M bash scripts/deploy/smoke.sh >"$TMP/out" 2>&1; }

mock good
smoke $A || { cat "$TMP/out"; fail "a good deployment did not pass"; }
echo "good deployment: $(grep -c '^ok ' "$TMP/out") checks passed"

kill "${pids[-1]}"; mock leak
if smoke $A; then fail "a database that leaks rows passed"; fi
grep -q 'ANONYMOUS VISITOR CAN READ SCHOOLS' "$TMP/out" || { cat "$TMP/out"; fail "leak: wrong reason"; }
echo "leaking database: caught"

# The app was built for $A; a deployment whose auth Worker lives elsewhere is a wrong build.
if smoke http://127.0.0.1:8809; then fail "an app built for another auth server passed"; fi
grep -q 'policy does not allow http://127.0.0.1:8809' "$TMP/out" || { cat "$TMP/out"; fail "wrong build: wrong reason"; }
echo "app built with other settings: caught"
echo "deploy selftest ok"
