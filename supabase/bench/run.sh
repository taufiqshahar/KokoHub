#!/usr/bin/env bash
# Load benchmark: a throw-away PostgreSQL with all migrations, 100 schools × 1,000
# students (~1 GB), then the app's per-school queries as RLS-bound users.
# Fails if any query is slower than the limit in queries.sql. Takes a few minutes.
# Needs PostgreSQL 15+ binaries on PATH or PG_BIN.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
TMP="$(mktemp -d)"
PORT="${PGBENCH_PORT:-54339}"
cleanup() { "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
RUN_AS=()
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; RUN_AS=(runuser -u postgres --); fi
"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses='' -c shared_buffers=256MB" -l "$TMP/log" -w start >/dev/null

PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f "$ROOT/supabase/tests/00_supabase_stubs.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
echo "→ seeding (a few minutes)"
start=$(date +%s)
"${PSQL[@]}" -f "$HERE/seed.sql"
echo "  seeded in $(( $(date +%s) - start ))s"
"${PSQL[@]}" -f "$HERE/queries.sql"
echo "bench ok"
