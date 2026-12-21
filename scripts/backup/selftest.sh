#!/usr/bin/env bash
# Proves the backup scripts on a throw-away PostgreSQL: migrations + a small seed,
# backup, restore check, then a tampered manifest and a corrupted dump must FAIL.
# Needs PostgreSQL 15+ binaries on PATH or PG_BIN, and jq; age for the encryption round trip.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
TMP="$(mktemp -d)"
PORT="${PGBACKUP_PORT:-54349}"
RUN_AS=()
cleanup() { "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then chown -R postgres "$TMP"; RUN_AS=(runuser -u postgres --); fi
"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null

url() { echo "postgresql:///$1?host=$TMP&port=$PORT&user=postgres"; }
export PGOPTIONS='-c client_min_messages=warning'
PSQL=(psql "$(url postgres)" -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -f "$ROOT/supabase/platform/00_bootstrap.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
"${PSQL[@]}" -v schools=3 -v students=40 -f "$ROOT/supabase/bench/seed.sql" >/dev/null
"${PSQL[@]}" -c "create table auth.users (id uuid primary key, email text);
  insert into auth.users select id, 'u' || row_number() over () || '@example.test' from public.schools;" >/dev/null

fail() { echo "selftest: FAIL — $*" >&2; exit 1; }
fresh() { "${PSQL[@]}" -c "drop database if exists restore_$1" -c "create database restore_$1" >/dev/null; url "restore_$1"; }

# A role that RLS would filter must be refused up front, not produce a partial backup.
"${PSQL[@]}" -c "create role plain login; grant usage on schema public, app to plain; grant select on all tables in schema public to plain" >/dev/null
if DATABASE_URL="$(url postgres | sed 's/user=postgres/user=plain/')" "$HERE/backup.sh" "$TMP/plain" 2>"$TMP/err" >/dev/null; then fail "a role without BYPASSRLS was allowed"; fi
grep -q "must have BYPASSRLS" "$TMP/err" || fail "plain role failed for another reason: $(cat "$TMP/err")"

out="$TMP/out"
DATABASE_URL="$(url postgres)" "$HERE/backup.sh" "$out" >/dev/null
m="$(ls "$out"/*Z.json)"
jq -e '.counts["public.attendance"] > 0 and .policies > 50 and .schema.grants.n > 50 and .schema.functions.n > 20 and (.extra_tables == ["auth.users"])' "$m" >/dev/null \
  || fail "manifest is missing data: $(jq -c "{policies, extra_tables, schema}" "$m")"
RESTORE_URL="$(fresh ok)" "$HERE/verify.sh" "$out" || fail "a good backup did not verify"

# Each broken case must fail, and for the reason it was broken.
expect_fail() {  # db, expected message
  if RESTORE_URL="$(fresh "$1")" "$HERE/verify.sh" "$out" 2>"$TMP/err"; then fail "$1: passed"; fi
  grep -q "$2" "$TMP/err" || fail "$1: failed for another reason: $(cat "$TMP/err")"
}
cp "$m" "$TMP/m.bak"
jq '.counts["public.attendance"] += 1' "$TMP/m.bak" > "$m"
expect_fail count "differs from the backup"
cp "$TMP/m.bak" "$m"

dump="$(ls "$out"/*Z.pgc)"
cp "$dump" "$TMP/d.bak"
size="$(stat -c %s "$dump")"
printf 'x' | dd of="$dump" bs=1 seek=$((size - 2000)) conv=notrunc status=none
expect_fail checksum "does not match its checksum"
# Damage that slipped in before hashing (the checksum matches) must still be caught:
rehash() { jq --arg f "$(basename "$dump")" --arg v "$(sha256sum "$dump" | cut -d' ' -f1)" '.files[$f] = $v' "$TMP/m.bak" > "$m"; }
rehash  # 1. in the compressed data: the restore itself stops
expect_fail data "pg_restore"
# 2. in a definition (same length, so the archive still reads): the fingerprint differs
cp "$TMP/d.bak" "$dump"
at="$(grep -boa "'pk'" "$dump" | head -1 | cut -d: -f1)"
[ -n "$at" ] || fail "could not find a definition to alter in the dump"
printf "'xx'" | dd of="$dump" bs=1 seek="$at" conv=notrunc status=none
rehash
expect_fail definition "differs from the backup"
cp "$TMP/d.bak" "$dump"; cp "$TMP/m.bak" "$m"

# The recovery path in docs/BACKUP.md: what the workflow uploads, decrypted with the offline key.
if command -v age >/dev/null && command -v age-keygen >/dev/null; then
  age-keygen -o "$TMP/key.txt" 2>/dev/null
  tar -C "$out" -cf - . | age -r "$(age-keygen -y "$TMP/key.txt")" -o "$TMP/b.tar.age"
  mkdir "$TMP/back" && age -d -i "$TMP/key.txt" "$TMP/b.tar.age" | tar -C "$TMP/back" -xf -
  RESTORE_URL="$(fresh decrypted)" "$HERE/verify.sh" "$TMP/back" >/dev/null || fail "decrypted backup did not verify"
  echo "encrypt → decrypt → restore ok"
else
  echo "(age not installed: encryption round trip skipped)"
fi

# Neon + kokohub-auth: the logins are our own tables. They must be backed up (sessions
# excepted), restored and counted; a missing row must be caught.
"${PSQL[@]}" -c "create database neon_src" >/dev/null
NEON=(psql "$(url neon_src)" -X -q -v ON_ERROR_STOP=1)
"${NEON[@]}" -f "$ROOT/supabase/platform/00_bootstrap.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${NEON[@]}" -f "$f" >/dev/null; done
"${NEON[@]}" -f "$ROOT/supabase/platform/10_better_auth.sql" >/dev/null
"${NEON[@]}" -v schools=1 -v students=5 -f "$ROOT/supabase/bench/seed.sql" >/dev/null
"${NEON[@]}" -c "insert into auth.users (id, name, email, email_verified) select gen_random_uuid(), 'Guru ' || g, 'guru' || g || '@sekolah.test', true from generate_series(1, 3) g;
  insert into auth.accounts (user_id, account_id, provider_id, updated_at) select id, 'sub-' || email, 'google', now() from auth.users;
  insert into auth.jwks (public_key, private_key, alg, created_at) values ('{}', 'encrypted', 'ES256', now());
  insert into auth.sessions (user_id, token, expires_at, updated_at) select id, gen_random_uuid()::text, now() + interval '30 days', now() from auth.users;" >/dev/null
nout="$TMP/neon"
DATABASE_URL="$(url neon_src)" "$HERE/backup.sh" "$nout" >/dev/null
nm="$(ls "$nout"/*Z.json)"
jq -e '.extra_tables == ["auth.users", "auth.accounts", "auth.jwks"] and .extra_counts == {"auth.users": 3, "auth.accounts": 3, "auth.jwks": 1}' "$nm" >/dev/null \
  || fail "Neon logins not in the manifest as expected: $(jq -c '{extra_tables, extra_counts}' "$nm")"
RESTORE_URL="$(fresh neon_ok)" "$HERE/verify.sh" "$nout" | grep -q "7 login rows" || fail "a good Neon backup did not verify with its logins"
cp "$nm" "$TMP/nm.bak"
jq '.extra_counts["auth.accounts"] += 1' "$TMP/nm.bak" > "$nm"
if RESTORE_URL="$(fresh neon_bad)" "$HERE/verify.sh" "$nout" 2>"$TMP/err" >/dev/null; then fail "a missing login row passed"; fi
grep -q "auth.accounts has 3 rows" "$TMP/err" || fail "missing login row failed for another reason: $(cat "$TMP/err")"
cp "$TMP/nm.bak" "$nm"
echo "Neon logins (users, Google accounts, signing keys) backed up, restored and counted; sessions left out"

echo "backup selftest ok: good backup verifies; wrong count, bad checksum, damaged data and altered definition are caught"
