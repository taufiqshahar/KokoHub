-- Step 1 of moving sign-in off Supabase: export who can sign in, keeping their ids.
--
--   cd "$DIR" && psql "$SUPABASE_DB_URL" -f "$REPO/scripts/auth/export-supabase-users.sql"
--
-- Writes users.csv and google.csv into the current folder ($DIR). They hold e-mail addresses (personal data):
-- keep $DIR on an encrypted disk and delete it once imported (docs/AUTH.md).
-- Nothing secret is exported: there are no passwords (sign-in is magic link / Google)
-- and no tokens.
\set ON_ERROR_STOP on

-- Ids stay the same, so every school_members.user_id keeps pointing at the right person.
\copy (select u.id, lower(u.email) as email, u.email_confirmed_at is not null as email_verified, coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1)) as name, nullif(u.raw_user_meta_data ->> 'avatar_url', '') as image, u.created_at, coalesce(u.updated_at, u.created_at) as updated_at from auth.users u where u.email is not null and u.deleted_at is null and not coalesce(u.is_anonymous, false) order by u.created_at) to 'users.csv' with (format csv, header)

-- Google accounts, by Google's own user id ("sub"), so a teacher whose Google address
-- later changes still lands on the same KokoHub user.
\copy (select i.user_id, i.provider_id as account_id, i.created_at, coalesce(i.updated_at, i.created_at) as updated_at from auth.identities i join auth.users u on u.id = i.user_id where i.provider = 'google' and u.email is not null and u.deleted_at is null and not coalesce(u.is_anonymous, false) order by i.created_at) to 'google.csv' with (format csv, header)

select (select count(*) from auth.users where email is not null and deleted_at is null and not coalesce(is_anonymous, false)) as users_exported,
       (select count(*) from auth.identities i join auth.users u on u.id = i.user_id
         where i.provider = 'google' and u.email is not null and u.deleted_at is null and not coalesce(u.is_anonymous, false)) as google_accounts_exported;
