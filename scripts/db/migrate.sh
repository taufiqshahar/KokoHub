#!/usr/bin/env bash
# Applies KokoHub's SQL migrations to a database, once each, in order.
#
#   DATABASE_URL=postgres://... scripts/db/migrate.sh [--platform] [--status | --baseline]
#
#   --platform  Neon / self-hosted: first apply supabase/platform/*.sql (API roles,
#               auth.uid(), the kokohub-auth tables). NEVER on Supabase, which has its own.
#   --status    Show what is applied, pending or changed; apply nothing.
#   --baseline  Record every file as applied without running it: once, for a database
#               whose schema was created before this runner (e.g. the Supabase project).
#
# Guarantees:
#   * a ledger (ops.schema_migrations) with each file's SHA-256: a file edited after it
#     was applied stops the run before anything happens (add a new migration instead);
#   * one transaction per file, its ledger row in the same transaction: a failure leaves
#     that file wholly unapplied, and the next run picks it up again;
#   * an advisory lock: two deploys at once are safe; the second waits, then skips
#     whatever the first applied;
#   * lock_timeout, so a migration waiting on a busy table gives up instead of
#     stalling the app behind it.
#
# DATABASE_URL must be a direct or session-mode connection (advisory locks do not
# survive a transaction-mode pooler), as the owner of the schema.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIGRATIONS="${MIGRATIONS_DIR:-$ROOT/supabase/migrations}"
PLATFORM="${PLATFORM_DIR:-$ROOT/supabase/platform}"
LOCK_TIMEOUT="${MIGRATE_LOCK_TIMEOUT:-10s}"

platform=0; mode=apply
for a in "$@"; do
  case "$a" in
    --platform) platform=1 ;;
    --status) mode=status ;;
    --baseline) mode=baseline ;;
    *) echo "migrate: unknown option $a" >&2; exit 2 ;;
  esac
done

PSQL=(psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1)
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

# name<TAB>path<TAB>sha256, in the order they must run. Names are stable across checkouts.
files() {
  if [ "$platform" = 1 ]; then
    for f in "$PLATFORM"/*.sql; do [ -e "$f" ] && printf 'platform/%s\t%s\n' "$(basename "$f")" "$f"; done
  fi
  for f in "$MIGRATIONS"/*.sql; do [ -e "$f" ] && printf 'migrations/%s\t%s\n' "$(basename "$f")" "$f"; done
}
plan="$(files | while IFS=$'\t' read -r n p; do printf '%s\t%s\t%s\n' "$n" "$p" "$(sha256sum "$p" | cut -d' ' -f1)"; done)"
[ -n "$plan" ] || { echo "migrate: no migration files found" >&2; exit 1; }

ledger=""
if [ "$("${PSQL[@]}" -c "select to_regclass('ops.schema_migrations') is not null")" = t ]; then
  ledger="$("${PSQL[@]}" -c "select coalesce(string_agg(name || E'\t' || sha256, E'\n' order by name), '') from ops.schema_migrations")"
fi

# Refuse to run if the database and the code disagree about the past.
problems=""
declare -A want=()
while IFS=$'\t' read -r n _ sum; do want[$n]="$sum"; done <<<"$plan"
declare -A have=()
if [ -n "$ledger" ]; then
  while IFS=$'\t' read -r n sum; do
    have[$n]="$sum"
    if [ -z "${want[$n]:-}" ]; then
      # Platform files are only part of the plan with --platform.
      [[ "$n" == platform/* && "$platform" = 0 ]] && continue
      problems+="  $n is applied but missing here (is this an older checkout?)"$'\n'
    elif [ "${want[$n]}" != "$sum" ]; then
      problems+="  $n was changed after it was applied (add a new migration instead)"$'\n'
    fi
  done <<<"$ledger"
fi

if [ "$mode" = status ]; then
  while IFS=$'\t' read -r n _ sum; do
    if [ -z "${have[$n]:-}" ]; then s=pending; elif [ "${have[$n]}" != "$sum" ]; then s=CHANGED; else s=applied; fi
    printf '%-9s %s\n' "$s" "$n"
  done <<<"$plan"
  [ -z "$problems" ] || { printf 'migrate: problems:\n%s' "$problems" >&2; exit 1; }
  exit 0
fi
[ -z "$problems" ] || { printf 'migrate: refusing to run:\n%s' "$problems" >&2; exit 1; }

if [ "$mode" = baseline ] && [ -n "$ledger" ]; then
  echo "migrate: --baseline is only for a database with no ledger yet" >&2; exit 1
fi

# One session: take the lock, then for each file check again (inside the lock) whether
# it is still pending, and apply it with its ledger row in one transaction.
script="$(mktemp)"; log="$(mktemp)"
trap 'rm -f "$script" "$log"' EXIT
{
  echo "set lock_timeout = '$LOCK_TIMEOUT';"
  echo "select pg_advisory_lock(hashtext('kokohub:migrate'));"
  echo "create schema if not exists ops;"
  echo "create table if not exists ops.schema_migrations (name text primary key, sha256 text not null,"
  echo "  applied_at timestamptz not null default now(), applied_by text not null default current_user,"
  echo "  baseline boolean not null default false);"
  echo "revoke all on schema ops from public;"
  while IFS=$'\t' read -r n p sum; do
    q="${n//\'/\'\'}"
    echo "select not exists (select 1 from ops.schema_migrations where name = '$q') as todo \\gset"
    echo "\\if :todo"
    if [ "$mode" = baseline ]; then
      echo "  insert into ops.schema_migrations (name, sha256, baseline) values ('$q', '$sum', true);"
      echo "  \\echo baseline $n"
    else
      echo "  \\echo applying $n"
      echo "  begin;"
      echo "  insert into ops.schema_migrations (name, sha256) values ('$q', '$sum');"
      echo "  \\i '${p//\'/\'\'}'"
      echo "  commit;"
    fi
    echo "\\endif"
  done <<<"$plan"
  echo "select pg_advisory_unlock(hashtext('kokohub:migrate'));"
} > "$script"
set +e
"${PSQL[@]}" -f "$script" > "$log"
status=$?
set -e
grep -v -x -e '' -e 't' "$log" || true
[ "$status" = 0 ] || { echo "migrate: stopped on an error; files before it are applied, the rest are not" >&2; exit "$status"; }
echo "migrate: up to date ($(grep -c . <<<"$plan") files)"
