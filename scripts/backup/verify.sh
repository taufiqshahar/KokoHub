#!/usr/bin/env bash
# Restores a backup into an EMPTY database and checks it against the manifest:
# every table's exact row count, and a fingerprint of every definition (functions,
# RLS policies, constraints, indexes, columns, triggers, enums). Run on every backup, before it is uploaded.
#
#   RESTORE_URL=postgres://.../empty_db scripts/backup/verify.sh OUT_DIR
#
# The target gets the platform stand-ins first (roles, auth.uid(), storage), the
# same ones the SQL tests use, so the dump restores on a plain PostgreSQL.
set -euo pipefail
: "${RESTORE_URL:?RESTORE_URL is required (an empty database)}"
OUT="${1:?usage: verify.sh OUT_DIR}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
manifest="$(ls -1 "$OUT"/kokohub-*Z.json | tail -1)"
name="$(jq -r .name "$manifest")"
P=(psql "$RESTORE_URL" -X -q -A -t -v ON_ERROR_STOP=1)

# Files are the ones the manifest describes.
while IFS=$'\t' read -r f sum; do
  [ "$(sha256sum "$OUT/$f" | cut -d' ' -f1)" = "$sum" ] || { echo "verify: $f does not match its checksum" >&2; exit 1; }
done < <(jq -r '.files | to_entries[] | [.key, .value] | @tsv' "$manifest")

[ "$("${P[@]}" -c "select count(*) from pg_namespace where nspname = 'app'")" = "0" ] \
  || { echo "verify: RESTORE_URL must be an empty database" >&2; exit 1; }
"${P[@]}" -f "$ROOT/supabase/platform/00_bootstrap.sql" >/dev/null
# Grants are restored and compared too (without them the app fails under RLS), so every
# role they name must exist. Roles are cluster-wide: use a throw-away server.
pg_restore --schema-only --file=- "$OUT/$name.pgc" \
  | grep -oE '^(GRANT .* TO|REVOKE .* FROM|ALTER DEFAULT PRIVILEGES FOR ROLE) [^;]+' \
  | sed -E 's/^(GRANT .* TO|REVOKE .* FROM|ALTER DEFAULT PRIVILEGES FOR ROLE) //; s/ (IN SCHEMA|GRANT|REVOKE|WITH) .*//' \
  | tr ',' '\n' | sed -E 's/^ +| +$//g; s/^"(.*)"$/\1/' | grep -vx -e PUBLIC -e '' | sort -u \
  | while IFS= read -r role; do
      printf '%s\n' "select format('create role %I nologin', :'r') where not exists (select 1 from pg_roles where rolname = :'r') \\gexec" \
        | "${P[@]}" -v r="$role" >/dev/null
    done
# Every database already has schema public, so its CREATE is left out of the list.
pg_restore --list "$OUT/$name.pgc" | grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public ' > "$OUT/.restore.list"
# Owners name roles of the source platform; objects are owned by the restoring role instead.
pg_restore --no-owner --exit-on-error --use-list="$OUT/.restore.list" \
  --dbname="$RESTORE_URL" "$OUT/$name.pgc"
rm -f "$OUT/.restore.list"
if [ -f "$OUT/$name-auth.pgc" ]; then
  if jq -e '.extra_tables | index("auth.accounts")' "$manifest" >/dev/null; then
    # kokohub-auth (Neon): our own identity tables. Restore them, in order (users before
    # the accounts that reference them), and check every count.
    "${P[@]}" -f "$ROOT/supabase/platform/10_better_auth.sql" >/dev/null
    for t in $(jq -r '.extra_tables[]' "$manifest"); do
      pg_restore --data-only --exit-on-error --schema="${t%%.*}" --table="${t#*.}" --dbname="$RESTORE_URL" "$OUT/$name-auth.pgc"
      n="$("${P[@]}" -c "select count(*) from $t")"
      want_n="$(jq -r --arg t "$t" '.extra_counts[$t]' "$manifest")"
      [ "$n" = "$want_n" ] || { echo "verify: $t has $n rows after restore, the backup says $want_n" >&2; exit 1; }
    done
  else
    # Supabase's own auth schema cannot be recreated here: check the archive reads.
    pg_restore --list "$OUT/$name-auth.pgc" >/dev/null
  fi
fi

schemas_sql="array[$(jq -r '.schemas | map("'"'"'" + . + "'"'"'") | join(",")' "$manifest")]"
got="$("${P[@]}" -c "$(sed "s/:schemas/$schemas_sql/g" "$HERE/facts.sql")")"
want="$(jq -c '{counts, policies, schema}' "$manifest")"
got="$(jq -c '{counts, policies, schema}' <<<"$got")"
if [ "$got" != "$want" ]; then
  echo "verify: restored database differs from the backup" >&2
  diff <(jq -S . <<<"$want") <(jq -S . <<<"$got") >&2 || true
  exit 1
fi
rows="$(jq '[.counts[]] | add' "$manifest")"
logins="$(jq '[.extra_counts // {} | .[]] | add // 0' "$manifest")"
echo "verify: $name restored: $(jq '.counts | length' "$manifest") tables, $rows rows, $(jq .policies "$manifest") policies, $logins login rows — all match"
