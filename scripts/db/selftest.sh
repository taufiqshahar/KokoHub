#!/usr/bin/env bash
# Proves scripts/db/migrate.sh on a throw-away PostgreSQL: the schema it builds is the
# one the tests use; reruns, new files, edited files, failures, two runners at once,
# baselining an existing database and a busy table all behave as documented.
# Needs PostgreSQL 15+ binaries on PATH or PG_BIN, and jq.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
TMP="$(mktemp -d)"
PORT="${PGMIGRATE_PORT:-54359}"
RUN_AS=()
cleanup() { "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; RUN_AS=(runuser -u postgres --); fi
"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null

url() { echo "postgresql:///$1?host=$TMP&port=$PORT&user=postgres"; }
export PGOPTIONS='-c client_min_messages=warning'
q() { psql "$(url "$1")" -X -q -A -t -v ON_ERROR_STOP=1 -c "$2"; }
newdb() { q postgres "create database $1" >/dev/null; }
migrate() { local db="$1"; shift; DATABASE_URL="$(url "$db")" "$HERE/migrate.sh" "$@"; }
fail() { echo "selftest: FAIL — $*" >&2; exit 1; }
fingerprint() { psql "$(url "$1")" -X -q -A -t -v ON_ERROR_STOP=1 -c "$(sed "s/:schemas/array['public','app']/g" "$ROOT/scripts/backup/facts.sql")" | jq -c '{policies, schema}'; }

# 1. A fresh database gets exactly the schema the SQL tests run against.
newdb fresh
migrate fresh --platform >/dev/null
newdb manual
for f in "$ROOT"/supabase/platform/00_bootstrap.sql "$ROOT"/supabase/migrations/*.sql; do
  psql "$(url manual)" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
[ "$(fingerprint fresh)" = "$(fingerprint manual)" ] || fail "migrate.sh built a different schema from the tests'"
total=$(( $(ls "$ROOT"/supabase/platform/*.sql | wc -l) + $(ls "$ROOT"/supabase/migrations/*.sql | wc -l) ))
[ "$(q fresh 'select count(*) from ops.schema_migrations')" = "$total" ] || fail "ledger does not list every file"
[ "$(q fresh "select has_schema_privilege('anon', 'ops', 'usage') or has_schema_privilege('authenticated', 'ops', 'usage')")" = f ] \
  || fail "the ledger schema is visible to API roles"
echo "fresh database: same schema as the tests, $total files in the ledger"

# 2. Running again does nothing.
out="$(migrate fresh --platform)"
grep -q applying <<<"$out" && fail "a second run applied something: $out"
echo "rerun: nothing applied"

# The remaining cases use a copy of the migrations, so files can be added and broken.
M="$TMP/migrations"; cp -r "$ROOT/supabase/migrations" "$M"
export MIGRATIONS_DIR="$M"

# 3. A new file is applied, alone.
echo "create table public.selftest_new (id int);" > "$M/29990101000000_new.sql"
out="$(migrate fresh --platform)"
[ "$(grep -c applying <<<"$out")" = 1 ] && grep -q 29990101000000_new <<<"$out" || fail "new file: $out"
echo "new migration: applied alone"

# 4. An applied file that was edited stops everything, including pending files.
echo "-- edited" >> "$M/20261205000001_core_schema.sql"
echo "create table public.selftest_pending (id int);" > "$M/29990102000000_pending.sql"
if migrate fresh --platform 2>"$TMP/err" >/dev/null; then fail "an edited migration was accepted"; fi
grep -q "20261205000001_core_schema.sql was changed" "$TMP/err" || fail "edited: wrong reason: $(cat "$TMP/err")"
[ "$(q fresh "select to_regclass('public.selftest_pending') is null")" = t ] || fail "a pending file ran despite the edit"
st="$(migrate fresh --platform --status 2>/dev/null)" && fail "--status hid an edited migration"
grep -q "^CHANGED   migrations/20261205000001_core_schema.sql" <<<"$st" || fail "--status did not mark the edit: $st"
grep -q "^pending   migrations/29990102000000_pending.sql" <<<"$st" || fail "--status did not list the pending file: $st"
cp "$ROOT/supabase/migrations/20261205000001_core_schema.sql" "$M/"
rm "$M/29990102000000_pending.sql"
echo "edited migration: refused before anything ran"

# 5. A failing file is rolled back whole and not recorded; files before it stay applied;
#    once fixed, the next run applies it.
echo "create table public.selftest_ok (id int);" > "$M/29990103000000_ok.sql"
printf 'create table public.selftest_half (id int);\nselect no_such_function();\n' > "$M/29990104000000_bad.sql"
if migrate fresh --platform >/dev/null 2>&1; then fail "a failing migration reported success"; fi
[ "$(q fresh "select to_regclass('public.selftest_ok') is not null, to_regclass('public.selftest_half') is null,
  exists (select 1 from ops.schema_migrations where name = 'migrations/29990104000000_bad.sql')")" = "t|t|f" ] \
  || fail "failure was not contained"
echo "create table public.selftest_half (id int);" > "$M/29990104000000_bad.sql"
out="$(migrate fresh --platform 2>&1)" || true; grep -q "applying migrations/29990104000000_bad.sql" <<<"$out" || fail "fixed file was not applied: $out"
echo "failing migration: rolled back whole, applied after the fix"

# 6. Two deploys at once: both succeed, every file runs once.
newdb race
migrate race --platform >"$TMP/r1" 2>&1 & p1=$!
migrate race --platform >"$TMP/r2" 2>&1 & p2=$!
wait $p1 || fail "runner 1 failed: $(cat "$TMP/r1")"
wait $p2 || fail "runner 2 failed: $(cat "$TMP/r2")"
n="$(ls "$ROOT"/supabase/platform/*.sql "$M"/*.sql | wc -l)"
[ "$(cat "$TMP/r1" "$TMP/r2" | grep -c applying)" = "$n" ] || fail "files ran more or less than once: $(cat "$TMP/r1" "$TMP/r2" | grep -c applying) of $n"
echo "two runners at once: each file applied exactly once"

# 7. An existing database (built before this runner) is baselined once, then migrates.
newdb existing
for f in "$ROOT"/supabase/platform/00_bootstrap.sql "$ROOT"/supabase/migrations/*.sql; do
  psql "$(url existing)" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
DATABASE_URL="$(url existing)" MIGRATIONS_DIR="$ROOT/supabase/migrations" "$HERE/migrate.sh" --baseline >/dev/null
[ "$(q existing 'select count(*) filter (where baseline) = count(*) from ops.schema_migrations')" = t ] || fail "baseline rows not marked"
out="$(migrate existing)"
[ "$(grep -c applying <<<"$out")" = "$(ls "$M"/2999*.sql | wc -l)" ] || fail "after baseline, expected only the new files: $out"
if migrate existing --baseline 2>/dev/null >/dev/null; then fail "a second baseline was allowed"; fi
# Without --platform, platform rows in the ledger are not "missing".
migrate fresh >/dev/null || fail "a run without --platform complained about platform files"
echo "baseline: existing schema recorded once, later files applied; platform rows tolerated"

# 8. A table held by a long transaction: the migration gives up after lock_timeout.
newdb busy
migrate busy --platform >/dev/null
echo "alter table public.schools add column selftest_col int;" > "$M/29990105000000_busy.sql"
psql "$(url busy)" -X -q -c "begin; lock table public.schools in access share mode; select pg_sleep(8); commit;" >/dev/null 2>&1 & holder=$!
sleep 1
start=$(date +%s)
if MIGRATE_LOCK_TIMEOUT=1s migrate busy --platform >/dev/null 2>"$TMP/err"; then fail "migration ran despite the busy table"; fi
took=$(( $(date +%s) - start ))
grep -q "lock timeout" "$TMP/err" || fail "busy: wrong reason: $(cat "$TMP/err")"
[ "$took" -lt 6 ] || fail "busy: waited ${took}s instead of giving up"
wait $holder || true
out="$(migrate busy --platform 2>&1)" || true; grep -q 29990105000000_busy <<<"$out" || fail "busy migration not applied once free: $out"
echo "busy table: gave up after lock_timeout (${took}s), applied once free"

echo "migrate selftest ok"
