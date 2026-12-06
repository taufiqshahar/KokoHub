-- KokoHub — harden the schools row before billing goes live.
--
-- 1. Admins could UPDATE every column of their school, including plan,
--    plan_expires_at (free subscription) and current_year (skip a year without
--    promoting students). Now only profile columns are client-writable.
-- 2. promote_year therefore runs as SECURITY DEFINER. That is safe because it
--    checks the admin role first and every statement is filtered by p_school.
-- 3. promote_year now locks the school row: two concurrent calls used to both
--    read the same year and promote every student twice.

revoke update on public.schools from authenticated;
grant update (name, code, address, state, system_name, logo_path, low_attendance_threshold)
  on public.schools to authenticated;

create or replace function public.promote_year(
  p_school          uuid,
  p_new_year        smallint,
  p_carry_components public.component[] default array['RS']::public.component[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old    smallint;
  v_level  public.school_level;
  v_final  smallint;
  n_prom   integer;
  n_grad   integer;
  n_carry  integer;
begin
  if not app.has_role(p_school, array['admin']::public.member_role[]) then
    raise exception 'Hanya pentadbir boleh menaikkan tahun.' using errcode = '42501';
  end if;
  -- Row lock: a double-click must not promote students twice.
  select current_year, level into v_old, v_level from public.schools where id = p_school for update;
  if p_new_year <> v_old + 1 then
    raise exception 'Tahun baharu mesti %.', v_old + 1 using errcode = '22023';
  end if;
  v_final := case v_level when 'rendah' then 6 else 5 end;

  update public.students set status = 'tamat'
  where school_id = p_school and status = 'aktif' and grade >= v_final;
  get diagnostics n_grad = row_count;

  update public.students set grade = grade + 1
  where school_id = p_school and status = 'aktif';
  get diagnostics n_prom = row_count;

  insert into public.memberships (school_id, year, student_id, unit_id, component, position, position_rank)
  select m.school_id, p_new_year, m.student_id, m.unit_id, m.component, 'Ahli', 99
  from public.memberships m
  join public.students s on s.id = m.student_id and s.status = 'aktif'
  where m.school_id = p_school and m.year = v_old and m.component = any (p_carry_components)
  on conflict (student_id, year, component) do nothing;
  get diagnostics n_carry = row_count;

  insert into public.unit_advisors (school_id, unit_id, teacher_id, year)
  select a.school_id, a.unit_id, a.teacher_id, p_new_year
  from public.unit_advisors a where a.school_id = p_school and a.year = v_old
  on conflict do nothing;

  update public.schools set current_year = p_new_year where id = p_school;

  return jsonb_build_object('promoted', n_prom, 'graduated', n_grad, 'carried_memberships', n_carry);
end $$;

revoke all on function public.promote_year from public, anon;
grant execute on function public.promote_year to authenticated;
