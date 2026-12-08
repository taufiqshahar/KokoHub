-- Times what the app loads for one school, as an RLS-bound user, and fails above a
-- limit. The limit is generous (shared CI machines); the regression it guards
-- against took 11 s per query.
\set ON_ERROR_STOP on
create function pg_temp.bench(p_user uuid, p_school uuid, p_limit_ms int) returns void
language plpgsql as $$
declare
  q text;
  t0 timestamptz;
  ms numeric;
  n bigint;
  worst numeric := 0;
begin
  perform set_config('request.jwt.claim.sub', p_user::text, false);
  foreach q in array array[
    'select count(*) from public.student_attendance_summary where school_id = $1 and year = 2027',
    'select count(*) from public.meeting_summary where school_id = $1 and year = 2027',
    'select count(*) from public.memberships where school_id = $1 and year = 2027',
    'select count(*) from public.students where school_id = $1',
    'select count(*) from public.units where school_id = $1',
    'select count(*) from public.unit_advisors where school_id = $1 and year = 2027',
    'select count(*) from public.attendance where school_id = $1'
  ] loop
    execute q using p_school into n;          -- warm-up
    t0 := clock_timestamp();
    execute q using p_school into n;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
    raise notice '% ms  % rows  %', lpad(ms::text, 7), lpad(n::text, 6), q;
    if n = 0 then raise exception 'no rows for %: RLS or seed broken', q; end if;
    worst := greatest(worst, ms);
  end loop;
  if worst > p_limit_ms then
    raise exception 'slowest query took % ms (limit % ms)', worst, p_limit_ms;
  end if;
end $$;
grant execute on function pg_temp.bench to authenticated;

set role authenticated;
\echo == teacher, school 42
select pg_temp.bench('00000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-000000000042', 500);
\echo == admin, school 43
select pg_temp.bench('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000043', 500);
reset role;
