-- Step 2: load the export into the kokohub-auth tables (supabase/platform/10_better_auth.sql).
--
--   cd "$DIR" && psql "$NEW_DB_URL" -f "$REPO/scripts/auth/import-users.sql"
--
-- Reads users.csv and google.csv from the current folder.
--
-- All or nothing, and safe to run again (already-imported rows are skipped). Stops if an
-- e-mail already belongs to a different user id, rather than merging two people.
\set ON_ERROR_STOP on

begin;
create temp table in_users (
  id uuid, email text, email_verified boolean, name text, image text, created_at timestamptz, updated_at timestamptz
) on commit drop;
create temp table in_google (user_id uuid, account_id text, created_at timestamptz, updated_at timestamptz) on commit drop;
\copy in_users from 'users.csv' with (format csv, header)
\copy in_google from 'google.csv' with (format csv, header)

do $$ declare clash text; begin
  select string_agg(i.email, ', ') into clash
  from in_users i join auth.users u on u.email = lower(i.email) and u.id <> i.id;
  if clash is not null then
    raise exception 'These e-mails already belong to another user id: %', clash
      using hint = 'Someone signed in on the new system before the import. Resolve by hand (docs/AUTH.md).';
  end if;
end $$;

insert into auth.users (id, name, email, email_verified, image, created_at, updated_at)
select id, left(name, 120), lower(email), email_verified, image, created_at, updated_at from in_users
on conflict (id) do nothing;

insert into auth.accounts (user_id, account_id, provider_id, created_at, updated_at)
select g.user_id, g.account_id, 'google', g.created_at, g.updated_at
from in_google g join auth.users u on u.id = g.user_id
on conflict (provider_id, account_id) do nothing;

select (select count(*) from in_users) as users_in_file,
       (select count(*) from auth.users u join in_users i using (id)) as users_present,
       (select count(*) from in_google) as google_in_file,
       (select count(*) from auth.accounts a join in_google g on g.account_id = a.account_id and a.provider_id = 'google') as google_present;
commit;
