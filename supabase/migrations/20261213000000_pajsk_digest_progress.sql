-- KokoHub — monthly PAJSK digest, part 3: show the result of last month's list.
--
-- "Sejak laporan Mac 2027: 9 murid naik gred, termasuk 4 daripada senarai bulan lepas."
-- Proof of value in the school's own numbers is what a PK quotes at renewal time.
--
-- Each run stores a compact snapshot of every graded student's score and the list of
-- students who were one action away. The next month's digest compares against it.
-- Snapshots are service-role only (student marks; the app computes its own), kept for
-- two years, and deleted with the school.

create table public.pajsk_digest_snapshots (
  school_id  uuid not null references public.schools (id) on delete cascade,
  month      text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  year       smallint not null check (year between 2020 and 2100),
  -- {"grades": {"<student id>": [final, "grade"]}, "near": ["<student id>", ...]}
  data       jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 2097152),
  created_at timestamptz not null default now(),
  primary key (school_id, month)
);
alter table public.pajsk_digest_snapshots enable row level security;
revoke all on public.pajsk_digest_snapshots from anon, authenticated;

-- The latest snapshot of the same school year, or null (first month, or a new year).
create function public.pajsk_digest_previous(p_school uuid, p_year smallint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('month', s.month, 'data', s.data)
  from public.pajsk_digest_snapshots s
  where s.school_id = p_school and s.year = p_year
  order by s.month desc
  limit 1;
$$;

-- Saved after the month is recorded. Re-saving the same month replaces it.
create function public.pajsk_digest_snapshot(p_school uuid, p_month text, p_year smallint, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Bulan tidak sah: %', p_month using errcode = '22023';
  end if;
  if jsonb_typeof(p_data -> 'grades') is distinct from 'object' or jsonb_typeof(p_data -> 'near') is distinct from 'array' then
    raise exception 'Data snapshot tidak sah.' using errcode = '22023';
  end if;
  insert into public.pajsk_digest_snapshots (school_id, month, year, data)
  values (p_school, p_month, p_year, p_data)
  on conflict (school_id, month) do update set year = excluded.year, data = excluded.data, created_at = now();
  -- retention: two years is enough for any year-on-year comparison
  delete from public.pajsk_digest_snapshots
  where school_id = p_school and month < to_char((to_date(p_month, 'YYYY-MM') - interval '24 months'), 'YYYY-MM');
end $$;

revoke all on function public.pajsk_digest_previous, public.pajsk_digest_snapshot from public, anon, authenticated;
grant execute on function public.pajsk_digest_previous, public.pajsk_digest_snapshot to service_role;
