#!/usr/bin/env bash
# Dumps KokoHub's schemas from a consistent snapshot and writes a manifest of exact
# row counts taken from that same snapshot, so a restore can be checked against it.
#
#   DATABASE_URL=postgres://... scripts/backup/backup.sh OUT_DIR
#
# DATABASE_URL: a direct or session-mode connection (an exported snapshot does not
#   survive a transaction-mode pooler), as a role that bypasses RLS: otherwise
#   pg_dump stops with "query would be affected by row-level security policy"
#   rather than dumping only part of the data.
# BACKUP_SCHEMAS:      schemas dumped with schema + data (default "public app").
# BACKUP_EXTRA_TABLES: data-only tables kept beside them if they exist, in restore order.
#                      Default: the logins, wherever they live: auth.users and
#                      auth.identities (Supabase), auth.users, auth.accounts and
#                      auth.jwks (kokohub-auth on Neon). Sessions, sign-in links and
#                      rate-limit counters are left out on purpose: they expire within
#                      days, and restoring them could revive a session that was ended.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
OUT="${1:?usage: backup.sh OUT_DIR}"
SCHEMAS="${BACKUP_SCHEMAS:-public app}"
EXTRA="${BACKUP_EXTRA_TABLES:-auth.users auth.identities auth.accounts auth.jwks}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="kokohub-$stamp"

bypass="$(psql "$DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select rolsuper or rolbypassrls from pg_roles where rolname = current_user")"
[ "$bypass" = "t" ] || { echo "backup: role $(psql "$DATABASE_URL" -X -A -t -c 'select current_user') must have BYPASSRLS (see docs/BACKUP.md)" >&2; exit 1; }

# One session holds a read-only repeatable-read transaction open and exports its
# snapshot; pg_dump and the counts below both read from that same snapshot.
work="$(mktemp -d)"
holder=""
release() { touch "$work/done"; [ -z "$holder" ] || wait "$holder" 2>/dev/null || true; rm -rf "$work"; }
trap release EXIT
psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 >/dev/null <<SQL &
begin isolation level repeatable read read only;
select pg_export_snapshot() \g $work/snapshot
\! for i in \$(seq 36000); do [ -e $work/done ] && break; sleep 0.2; done
commit;
SQL
holder=$!
for _ in $(seq 300); do [ -s "$work/snapshot" ] && break; kill -0 "$holder" 2>/dev/null || break; sleep 0.2; done
snap="$(tr -d '[:space:]' < "$work/snapshot" 2>/dev/null || true)"
[[ "$snap" =~ ^[0-9A-F]+-[0-9A-F]+-[0-9]+$ ]] || { echo "backup: could not export a snapshot" >&2; exit 1; }

# Runs SQL inside the exported snapshot and prints its one-line answer.
in_snapshot() {
  psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 <<SQL
begin isolation level repeatable read read only;
set transaction snapshot '$snap';
$1
commit;
SQL
}
schemas_sql="array['$(echo "$SCHEMAS" | sed "s/ \+/','/g")']"
facts="$(in_snapshot "$(sed "s/:schemas/$schemas_sql/g" "$HERE/facts.sql")")"
jq -e . >/dev/null <<<"$facts" || { echo "backup: bad facts: $facts" >&2; exit 1; }

dump_args=(--snapshot="$snap" --format=custom --compress=9 --no-sync)
for s in $SCHEMAS; do dump_args+=(--schema="$s"); done
pg_dump "${dump_args[@]}" --file="$OUT/$name.pgc" "$DATABASE_URL"

present="$(in_snapshot "select coalesce(string_agg(t, ' ' order by i), '') from unnest(string_to_array('$EXTRA', ' ')) with ordinality x(t, i) where to_regclass(t) is not null;")"
# Their exact row counts, from the same snapshot, so a restore of them can be checked too.
extra_counts="$(in_snapshot "select coalesce(json_object_agg(t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', to_regclass(t)), false, true, '')))[1]::text::bigint), '{}') from unnest(string_to_array('$present', ' ')) t where t <> '';")"
if [ -n "$present" ]; then
  extra_args=(--snapshot="$snap" --format=custom --compress=9 --no-sync --data-only)
  for t in $present; do extra_args+=(--table="$t"); done
  pg_dump "${extra_args[@]}" --file="$OUT/$name-auth.pgc" "$DATABASE_URL"
fi

release; trap - EXIT

files="{}"
for f in "$OUT/$name".pgc "$OUT/$name"-auth.pgc; do
  [ -f "$f" ] || continue
  files="$(jq --arg k "$(basename "$f")" --arg v "$(sha256sum "$f" | cut -d' ' -f1)" '. + {($k): $v}' <<<"$files")"
done
jq -n --arg name "$name" --arg schemas "$SCHEMAS" --arg extra "$present" --argjson extra_counts "$extra_counts" \
  --arg dump "$(pg_dump --version)" --argjson facts "$facts" --argjson files "$files" \
  '{name: $name, schemas: ($schemas | split(" ")), extra_tables: ($extra | split(" ") | map(select(. != ""))), extra_counts: $extra_counts,
    pg_dump: $dump, files: $files} + $facts' > "$OUT/$name.json"
echo "$name"
