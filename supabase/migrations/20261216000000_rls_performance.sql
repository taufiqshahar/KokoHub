-- RLS performance: a 1,000-student school loaded its attendance summary in 11 s.
--
-- Measured on 100 schools × 1,000 students (4.8 M attendance rows), see supabase/bench:
--   attendance summary   11,400 ms → ~30 ms
--   meetings list        10,600 ms → ~20 ms
--
-- Three causes, three fixes. Who may read or write what does not change.
--
-- 1. "for all" write policies also apply to SELECT, and permissive policies are
--    OR-ed. So every attendance row read also ran app.can_manage_meeting(), a
--    subquery into meetings and units: 48,000 calls per page load. Each is split
--    into INSERT / UPDATE / DELETE policies with the very same expressions
--    (generated from pg_policies, so nothing is retyped by hand).
-- 2. SELECT policies called app.is_member(school_id) once per row. They now read
--    `school_id in (select app.my_school_ids())`: the set is computed once per
--    query (a hashed subplan), then each row is a hash lookup.
-- 3. Seven tables had no index starting with school_id, so a school's rows were
--    found by scanning every school's rows.

-- ---------------------------------------------------------------------------
-- The caller's schools, computed once per query
-- ---------------------------------------------------------------------------
create function app.my_school_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.school_id from public.school_members m where m.user_id = (select auth.uid())
$$;

create function app.my_staff_school_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.school_id from public.school_members m
  where m.user_id = (select auth.uid()) and m.role in ('admin', 'pk')
$$;

revoke all on function app.my_school_ids, app.my_staff_school_ids from public, anon;
grant execute on function app.my_school_ids, app.my_staff_school_ids to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Split every "for all" policy (same USING / WITH CHECK, same roles)
-- ---------------------------------------------------------------------------
do $$
declare
  p record;
  v_roles text;
begin
  for p in
    select tablename, policyname, roles, qual, with_check
    from pg_policies where schemaname = 'public' and cmd = 'ALL'
  loop
    select string_agg(quote_ident(r), ', ') into v_roles from unnest(p.roles) r;
    execute format('create policy %I on public.%I for insert to %s with check (%s)',
      p.policyname || '_insert', p.tablename, v_roles, coalesce(p.with_check, p.qual));
    execute format('create policy %I on public.%I for update to %s using (%s) with check (%s)',
      p.policyname || '_update', p.tablename, v_roles, p.qual, coalesce(p.with_check, p.qual));
    execute format('create policy %I on public.%I for delete to %s using (%s)',
      p.policyname || '_delete', p.tablename, v_roles, p.qual);
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- No. KP was readable only through its "for all" staff policy: keep staff read access.
create policy identities_staff_select on public.student_identities for select to authenticated
  using (school_id in (select app.my_staff_school_ids()));

-- ---------------------------------------------------------------------------
-- 2. SELECT policies: membership computed once per query
-- ---------------------------------------------------------------------------
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, roles from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual = 'app.is_member(school_id)'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
    execute format('create policy %I on public.%I for select to %s using (school_id in (select app.my_school_ids()))',
      p.policyname, p.tablename, (select string_agg(quote_ident(r), ', ') from unnest(p.roles) r));
  end loop;
end $$;

drop policy schools_select on public.schools;
create policy schools_select on public.schools for select to authenticated
  using (id in (select app.my_school_ids()));

drop policy audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using (school_id in (select app.my_staff_school_ids()));

-- Wrapped in a scalar subquery: evaluated once per query, not once per row.
drop policy billing_invoices_read on public.billing_invoices;
create policy billing_invoices_read on public.billing_invoices for select to authenticated
  using (school_id in (select app.my_staff_school_ids()) or (select app.is_platform_admin()));

drop policy billing_notifications_operator on public.billing_notifications;
create policy billing_notifications_operator on public.billing_notifications for select to authenticated
  using ((select app.is_platform_admin()));

drop policy billing_plans_read on public.billing_plans;
create policy billing_plans_read on public.billing_plans for select to authenticated
  using (active or (select app.is_platform_admin()));

drop policy schools_platform_read on public.schools;
create policy schools_platform_read on public.schools for select to authenticated
  using ((select app.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- 3. Every school-owned table can find one school's rows by index
-- ---------------------------------------------------------------------------
create index attendance_school_idx           on public.attendance (school_id, meeting_id);
create index memberships_school_year_idx     on public.memberships (school_id, year);
create index unit_advisors_school_year_idx   on public.unit_advisors (school_id, year);
create index meeting_teachers_school_idx     on public.meeting_teachers (school_id);
create index program_teachers_school_idx     on public.program_teachers (school_id);
create index program_participants_school_idx on public.program_participants (school_id);
create index achievement_students_school_idx on public.achievement_students (school_id);
