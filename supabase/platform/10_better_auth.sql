-- Identity tables for the kokohub-auth Worker (Better Auth: magic link + Google).
--
-- Apply on the Neon / self-hosted target ONLY, after the platform bootstrap that creates
-- schema auth with auth.uid() and auth.jwt(). Never on Supabase: there, schema auth
-- belongs to Supabase Auth.
--
-- The columns are exactly what workers/auth/src/auth.ts asks Better Auth for; the drift
-- test (workers/auth/src/auth.api.test.ts) fails if they ever disagree.
--
-- Security model:
--   * the Worker logs in as kokohub_auth, which can touch these tables and nothing else;
--   * anon / authenticated (what PostgREST runs as) have no rights on them, and schema
--     auth is not in PostgREST's db-schemas, so they are never exposed over the API;
--   * magic-link tokens are stored hashed, JWT private keys encrypted with the Worker secret.

create schema if not exists auth;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'kokohub_auth') then
    -- No password here: set one out of band (docs/AUTH.md), never in a migration.
    create role kokohub_auth nologin;
  end if;
end $$;
alter role kokohub_auth set search_path = auth;

create table auth.users (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  email          text not null unique,
  email_verified boolean not null,
  image          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table auth.sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  token      text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null
);
create index sessions_user_id_idx on auth.sessions (user_id);
create index sessions_expires_at_idx on auth.sessions (expires_at);

create table auth.accounts (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users (id) on delete cascade,
  account_id               text not null,          -- the provider's id for the user (Google "sub")
  provider_id              text not null,          -- 'google'
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,                   -- unused: passwords are disabled
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null,
  unique (provider_id, account_id)                 -- one KokoHub user per Google account
);
create index accounts_user_id_idx on auth.accounts (user_id);

create table auth.verifications (
  id         uuid primary key default gen_random_uuid(),
  identifier text not null,
  value      text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index verifications_identifier_idx on auth.verifications (identifier);
create index verifications_expires_at_idx on auth.verifications (expires_at);

create table auth.jwks (
  id          uuid primary key default gen_random_uuid(),
  public_key  text not null,
  private_key text not null,                       -- encrypted by Better Auth
  alg         text,
  crv         text,
  created_at  timestamptz not null,
  expires_at  timestamptz
);

create table auth.rate_limits (
  id           uuid primary key default gen_random_uuid(),
  key          text not null unique,
  count        integer not null,
  last_request bigint not null                     -- epoch milliseconds
);

-- Deletes what Better Auth no longer needs; the Worker's daily cron calls it.
create function auth.purge_expired() returns jsonb language plpgsql security invoker set search_path = '' as $$
declare s int; v int; r int;
begin
  delete from auth.sessions where expires_at < now() - interval '1 day';
  get diagnostics s = row_count;
  delete from auth.verifications where expires_at < now() - interval '1 day';
  get diagnostics v = row_count;
  delete from auth.rate_limits where last_request < (extract(epoch from now() - interval '1 day') * 1000)::bigint;
  get diagnostics r = row_count;
  return jsonb_build_object('sessions', s, 'verifications', v, 'rate_limits', r);
end $$;

revoke all on auth.users, auth.sessions, auth.accounts, auth.verifications, auth.jwks, auth.rate_limits
  from public, anon, authenticated;
revoke execute on function auth.purge_expired() from public, anon, authenticated;

grant usage on schema auth to kokohub_auth;
grant select, insert, update, delete
  on auth.users, auth.sessions, auth.accounts, auth.verifications, auth.jwks, auth.rate_limits
  to kokohub_auth;
grant execute on function auth.purge_expired() to kokohub_auth;
