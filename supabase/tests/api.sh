#!/usr/bin/env bash
# The app's real data layer (PostgrestRepo) and the media Worker's access check,
# against a real PostgREST in front of a throw-away PostgreSQL with every migration:
# signed tokens, roles and RLS exactly as in production.
#
# Needs PostgreSQL 15+ binaries (PATH or PG_BIN) and the PostgREST binary (PATH or
# POSTGREST_BIN; CI copies it from the official postgrest/postgrest image).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
POSTGREST="${POSTGREST_BIN:-$(command -v postgrest || true)}"
[ -x "$POSTGREST" ] || { echo "api tests: PostgREST not found (set POSTGREST_BIN)" >&2; exit 1; }
TMP="$(mktemp -d)"
PORT="${PGAPI_PORT:-54339}"
API_PORT="${PGRST_PORT:-54340}"
RUN_AS=()
pgrst=""
cleanup() {
  [ -z "$pgrst" ] || kill "$pgrst" 2>/dev/null || true
  "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -m fast stop >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; RUN_AS=(runuser -u postgres --); fi
"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/data/log" -w start >/dev/null

PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
export PGOPTIONS='-c client_min_messages=warning'
"${PSQL[@]}" -f "$HERE/00_supabase_stubs.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
# PostgREST logs in as `authenticator` and switches to the role named in each token.
"${PSQL[@]}" -c "create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;"

SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '/+=' | head -c 48)"
cat > "$TMP/postgrest.conf" <<CONF
db-uri = "postgresql:///postgres?host=$TMP&port=$PORT&user=authenticator"
db-schemas = "public"
db-anon-role = "anon"
db-pool = 5
db-max-rows = 1000
jwt-secret = "$SECRET"
server-host = "127.0.0.1"
server-port = $API_PORT
log-level = "error"
CONF
"$POSTGREST" "$TMP/postgrest.conf" > "$TMP/postgrest.log" 2>&1 &
pgrst=$!
for _ in $(seq 100); do curl -fs -o /dev/null "http://127.0.0.1:$API_PORT/" && break; sleep 0.1; done
curl -fs -o /dev/null "http://127.0.0.1:$API_PORT/" || { cat "$TMP/postgrest.log" >&2; exit 1; }

# `api.sh serve`: keep the server up for poking at it by hand (Ctrl-C to stop).
if [ "${1:-}" = "serve" ]; then
  echo "PostgREST: http://127.0.0.1:$API_PORT   JWT secret: $SECRET   psql: ${PSQL[*]}"
  echo "$SECRET" > "${API_SECRET_FILE:-/dev/null}"
  wait "$pgrst"; exit 0
fi
# db-max-rows = 1000 mirrors Supabase, so the repository's paging is really exercised.
KOKOHUB_API_URL="http://127.0.0.1:$API_PORT" KOKOHUB_JWT_SECRET="$SECRET" \
  npx vitest run --dir "$ROOT" 'api.test'
