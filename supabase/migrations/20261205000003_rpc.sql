-- KokoHub — RPCs. Multi-row writes go through these so they are atomic
-- (one transaction) — supabase-js cannot run a multi-statement transaction.
-- Write RPCs are SECURITY INVOKER: RLS still decides what the caller may touch.

-- ---------------------------------------------------------------------------
-- Onboarding: create a school and make the caller its first admin.
-- ---------------------------------------------------------------------------
create function public.create_school(
  p_name       text,
  p_level      public.school_level,
  p_year       smallint,
  p_admin_name text,
  p_code       text default null,
  p_address    text default null,
  p_state      text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_email   text := lower((select auth.jwt()) ->> 'email');
  v_school  uuid;
  v_teacher uuid;
begin
  if v_uid is null then
    raise exception 'Sila log masuk dahulu.' using errcode = '42501';
  end if;
  -- Abuse guard: a single account may own a handful of schools, not hundreds.
  if (select count(*) from public.school_members m where m.user_id = v_uid and m.role = 'admin') >= 3 then
    raise exception 'Had 3 sekolah bagi setiap akaun telah dicapai.' using errcode = 'check_violation';
  end if;

  insert into public.schools (name, level, current_year, code, address, state)
  values (upper(btrim(p_name)), p_level, p_year, nullif(upper(btrim(p_code)), ''), p_address, p_state)
  returning id into v_school;

  insert into public.teachers (school_id, name, email, title, user_id)
  values (v_school, upper(btrim(p_admin_name)), v_email, 'SETIAUSAHA KOKURIKULUM', v_uid)
  returning id into v_teacher;

  insert into public.school_members (school_id, user_id, role, teacher_id)
  values (v_school, v_uid, 'admin', v_teacher);

  return v_school;
end $$;

-- ---------------------------------------------------------------------------
-- Invitations: staff add a teacher with an e-mail; when that person signs in
-- (e-mail confirmed by Supabase Auth) they are linked to the teacher record.
-- ---------------------------------------------------------------------------
create function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_email text := lower((select auth.jwt()) ->> 'email');
  v_count integer := 0;
  t       record;
begin
  if v_uid is null or v_email is null then
    return 0;
  end if;
  for t in
    select id, school_id from public.teachers
    where lower(email) = v_email and user_id is null and active
  loop
    update public.teachers set user_id = v_uid where id = t.id;
    insert into public.school_members (school_id, user_id, role, teacher_id)
    values (t.school_id, v_uid, 'teacher', t.id)
    on conflict (school_id, user_id) do update set teacher_id = excluded.teacher_id
      where public.school_members.teacher_id is null;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Save a meeting report with its attendance and duty teachers, atomically.
-- ---------------------------------------------------------------------------
create function public.save_meeting(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_school uuid;
  v_acts   text[];
begin
  select u.school_id into v_school from public.units u where u.id = (p ->> 'unit_id')::uuid;
  if v_school is null then
    raise exception 'Unit tidak dijumpai.' using errcode = 'no_data_found';
  end if;

  select coalesce(array_agg(btrim(x)) filter (where btrim(x) <> ''), '{}')
    into v_acts
    from jsonb_array_elements_text(coalesce(p -> 'activities', '[]'::jsonb)) as x;

  if v_id is null then
    insert into public.meetings (
      school_id, year, unit_id, meeting_no, date, start_time, end_time, venue,
      civic_element, kbat_element, pikebm, objective, activities, reflection,
      prepared_by_name, prepared_by_title, verified_by_name, verified_by_title,
      photos, status, created_by)
    values (
      v_school, (p ->> 'year')::smallint, (p ->> 'unit_id')::uuid, (p ->> 'meeting_no')::smallint,
      (p ->> 'date')::date, nullif(p ->> 'start_time', '')::time, nullif(p ->> 'end_time', '')::time,
      nullif(btrim(p ->> 'venue'), ''), nullif(p ->> 'civic_element', ''), nullif(p ->> 'kbat_element', ''),
      nullif(p ->> 'pikebm', ''), btrim(p ->> 'objective'), v_acts, btrim(p ->> 'reflection'),
      btrim(p ->> 'prepared_by_name'), btrim(p ->> 'prepared_by_title'),
      nullif(btrim(p ->> 'verified_by_name'), ''), nullif(btrim(p ->> 'verified_by_title'), ''),
      array(select jsonb_array_elements_text(coalesce(p -> 'photos', '[]'::jsonb))),
      coalesce(nullif(p ->> 'status', ''), 'dihantar')::public.report_status,
      (select auth.uid()))
    returning id into v_id;
  else
    update public.meetings set
      unit_id = (p ->> 'unit_id')::uuid,
      year = (p ->> 'year')::smallint,
      meeting_no = (p ->> 'meeting_no')::smallint,
      date = (p ->> 'date')::date,
      start_time = nullif(p ->> 'start_time', '')::time,
      end_time = nullif(p ->> 'end_time', '')::time,
      venue = nullif(btrim(p ->> 'venue'), ''),
      civic_element = nullif(p ->> 'civic_element', ''),
      kbat_element = nullif(p ->> 'kbat_element', ''),
      pikebm = nullif(p ->> 'pikebm', ''),
      objective = btrim(p ->> 'objective'),
      activities = v_acts,
      reflection = btrim(p ->> 'reflection'),
      prepared_by_name = btrim(p ->> 'prepared_by_name'),
      prepared_by_title = btrim(p ->> 'prepared_by_title'),
      verified_by_name = nullif(btrim(p ->> 'verified_by_name'), ''),
      verified_by_title = nullif(btrim(p ->> 'verified_by_title'), ''),
      photos = array(select jsonb_array_elements_text(coalesce(p -> 'photos', '[]'::jsonb))),
      status = coalesce(nullif(p ->> 'status', ''), 'dihantar')::public.report_status
    where id = v_id and school_id = v_school;
    if not found then
      raise exception 'Laporan tidak dijumpai atau anda tiada kebenaran.' using errcode = '42501';
    end if;
  end if;

  delete from public.attendance where meeting_id = v_id;
  insert into public.attendance (school_id, meeting_id, student_id, present)
  select v_school, v_id, (a ->> 'student_id')::uuid, coalesce((a ->> 'present')::boolean, false)
  from jsonb_array_elements(coalesce(p -> 'attendance', '[]'::jsonb)) as a;

  delete from public.meeting_teachers where meeting_id = v_id;
  insert into public.meeting_teachers (school_id, meeting_id, teacher_id)
  select distinct v_school, v_id, t::uuid
  from jsonb_array_elements_text(coalesce(p -> 'teacher_ids', '[]'::jsonb)) as t;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Save an OPR programme with participants, teachers and achievements.
-- ---------------------------------------------------------------------------
create function public.save_program(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_school uuid := (p ->> 'school_id')::uuid;
  v_ach    uuid;
  a        jsonb;
  i        integer := 0;
begin
  if not app.is_member(v_school) then
    raise exception 'Tiada kebenaran.' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.programs (
      school_id, year, type, name, level, pajsk_tier, start_date, end_date, start_time, end_time,
      venue, organizer, component, unit_id, summary, prepared_by_name, prepared_by_title, photos, created_by)
    values (
      v_school, (p ->> 'year')::smallint, (p ->> 'type')::public.program_type, btrim(p ->> 'name'),
      (p ->> 'level')::public.program_level, nullif(p ->> 'pajsk_tier', '')::smallint,
      (p ->> 'start_date')::date, nullif(p ->> 'end_date', '')::date,
      nullif(p ->> 'start_time', '')::time, nullif(p ->> 'end_time', '')::time,
      btrim(p ->> 'venue'), nullif(btrim(p ->> 'organizer'), ''),
      nullif(p ->> 'component', '')::public.component, nullif(p ->> 'unit_id', '')::uuid,
      nullif(btrim(p ->> 'summary'), ''), btrim(p ->> 'prepared_by_name'), nullif(btrim(p ->> 'prepared_by_title'), ''),
      array(select jsonb_array_elements_text(coalesce(p -> 'photos', '[]'::jsonb))),
      (select auth.uid()))
    returning id into v_id;
  else
    update public.programs set
      year = (p ->> 'year')::smallint,
      type = (p ->> 'type')::public.program_type,
      name = btrim(p ->> 'name'),
      level = (p ->> 'level')::public.program_level,
      pajsk_tier = nullif(p ->> 'pajsk_tier', '')::smallint,
      start_date = (p ->> 'start_date')::date,
      end_date = nullif(p ->> 'end_date', '')::date,
      start_time = nullif(p ->> 'start_time', '')::time,
      end_time = nullif(p ->> 'end_time', '')::time,
      venue = btrim(p ->> 'venue'),
      organizer = nullif(btrim(p ->> 'organizer'), ''),
      component = nullif(p ->> 'component', '')::public.component,
      unit_id = nullif(p ->> 'unit_id', '')::uuid,
      summary = nullif(btrim(p ->> 'summary'), ''),
      prepared_by_name = btrim(p ->> 'prepared_by_name'),
      prepared_by_title = nullif(btrim(p ->> 'prepared_by_title'), ''),
      photos = array(select jsonb_array_elements_text(coalesce(p -> 'photos', '[]'::jsonb)))
    where id = v_id and school_id = v_school;
    if not found then
      raise exception 'OPR tidak dijumpai atau anda tiada kebenaran.' using errcode = '42501';
    end if;
  end if;

  delete from public.program_participants where program_id = v_id;
  insert into public.program_participants (school_id, program_id, student_id)
  select distinct v_school, v_id, s::uuid
  from jsonb_array_elements_text(coalesce(p -> 'participant_ids', '[]'::jsonb)) as s;

  delete from public.program_teachers where program_id = v_id;
  insert into public.program_teachers (school_id, program_id, teacher_id)
  select distinct v_school, v_id, t::uuid
  from jsonb_array_elements_text(coalesce(p -> 'teacher_ids', '[]'::jsonb)) as t;

  delete from public.achievements where program_id = v_id;   -- cascades to achievement_students
  for a in select * from jsonb_array_elements(coalesce(p -> 'achievements', '[]'::jsonb)) loop
    i := i + 1;
    insert into public.achievements (school_id, program_id, placement, kind, category, event, sort)
    values (v_school, v_id, (a ->> 'placement')::public.placement, (a ->> 'kind')::public.team_kind,
            nullif(btrim(a ->> 'category'), ''), nullif(btrim(a ->> 'event'), ''), i)
    returning id into v_ach;

    insert into public.achievement_students (school_id, achievement_id, student_id)
    select distinct v_school, v_ach, s::uuid
    from jsonb_array_elements_text(coalesce(a -> 'student_ids', '[]'::jsonb)) as s;

    -- Achievers are always participants.
    insert into public.program_participants (school_id, program_id, student_id)
    select distinct v_school, v_id, s::uuid
    from jsonb_array_elements_text(coalesce(a -> 'student_ids', '[]'::jsonb)) as s
    on conflict do nothing;
  end loop;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Bulk import students (paste from IDME / Excel). Idempotent: matches by IC,
-- then by name + class; creates missing units; sets one membership per component.
-- rows: [{name, ic_no?, gender?, grade, class_name, units: {PBB?, KP?, SP?, RS?}}]
-- ---------------------------------------------------------------------------
create function public.import_students(p_school uuid, p_year smallint, p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  r           jsonb;
  v_sid       uuid;
  v_uid       uuid;
  v_ic        text;
  v_name      text;
  v_class     text;
  v_gender    char(1);
  v_uname     text;
  c           public.component;
  n_ins       integer := 0;
  n_upd       integer := 0;
  n_mem       integer := 0;
  n_units     integer := 0;
begin
  if not app.is_staff(p_school) then
    raise exception 'Hanya pentadbir boleh mengimport murid.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 3000 then
    raise exception 'Data import tidak sah (maksimum 3000 baris).' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_name  := upper(regexp_replace(btrim(r ->> 'name'), '\s+', ' ', 'g'));
    v_class := upper(regexp_replace(btrim(r ->> 'class_name'), '\s+', ' ', 'g'));
    v_ic    := nullif(regexp_replace(coalesce(r ->> 'ic_no', ''), '[^0-9]', '', 'g'), '');
    if v_ic is not null and v_ic !~ '^[0-9]{12}$' then
      v_ic := null;   -- ignore malformed IC rather than failing the whole batch
    end if;
    v_gender := coalesce(
      nullif(upper(left(r ->> 'gender', 1)), ''),
      case when v_ic is not null then case when right(v_ic, 1)::int % 2 = 1 then 'L' else 'P' end end);
    if v_gender not in ('L', 'P') then v_gender := null; end if;

    v_sid := null;
    if v_ic is not null then
      select i.student_id into v_sid from public.student_identities i
      where i.school_id = p_school and i.ic_no = v_ic;
    end if;
    if v_sid is null then
      select s.id into v_sid from public.students s
      where s.school_id = p_school and upper(s.name) = v_name and upper(s.class_name) = v_class
      limit 1;
    end if;

    if v_sid is null then
      insert into public.students (school_id, name, gender, grade, class_name)
      values (p_school, v_name, v_gender, (r ->> 'grade')::smallint, v_class)
      returning id into v_sid;
      n_ins := n_ins + 1;
    else
      update public.students set
        name = v_name, class_name = v_class, grade = (r ->> 'grade')::smallint,
        gender = coalesce(v_gender, gender), status = 'aktif'
      where id = v_sid;
      n_upd := n_upd + 1;
    end if;

    if v_ic is not null then
      insert into public.student_identities (student_id, school_id, ic_no)
      values (v_sid, p_school, v_ic)
      on conflict (student_id) do update set ic_no = excluded.ic_no;
    end if;

    foreach c in array enum_range(null::public.component) loop
      v_uname := nullif(upper(regexp_replace(btrim(coalesce(r -> 'units' ->> c::text, '')), '\s+', ' ', 'g')), '');
      continue when v_uname is null;

      select u.id into v_uid from public.units u
      where u.school_id = p_school and u.component = c and upper(btrim(u.name)) = v_uname;
      if v_uid is null then
        insert into public.units (school_id, component, name) values (p_school, c, v_uname)
        returning id into v_uid;
        n_units := n_units + 1;
      end if;

      insert into public.memberships (school_id, year, student_id, unit_id, component)
      values (p_school, p_year, v_sid, v_uid, c)
      on conflict (student_id, year, component) do update set
        unit_id       = excluded.unit_id,
        position      = case when public.memberships.unit_id = excluded.unit_id then public.memberships.position else 'Ahli' end,
        position_rank = case when public.memberships.unit_id = excluded.unit_id then public.memberships.position_rank else 99 end;
      n_mem := n_mem + 1;
      v_uid := null;
    end loop;
  end loop;

  return jsonb_build_object('inserted', n_ins, 'updated', n_upd, 'memberships', n_mem, 'units_created', n_units);
end $$;

-- ---------------------------------------------------------------------------
-- Year roll-over (Naik Tahun). Data of previous years stays intact — the year
-- is a dimension, so no separate "archive" copy is needed.
-- ---------------------------------------------------------------------------
create function public.promote_year(
  p_school          uuid,
  p_new_year        smallint,
  p_carry_components public.component[] default array['RS']::public.component[]
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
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
  select current_year, level into v_old, v_level from public.schools where id = p_school;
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

-- ---------------------------------------------------------------------------
-- Read model for dashboards: one row per meeting with attendance counts.
-- security_invoker => RLS of the underlying tables applies.
-- ---------------------------------------------------------------------------
create view public.meeting_summary with (security_invoker = true) as
select m.id, m.school_id, m.year, m.unit_id, m.meeting_no, m.date, m.status, m.objective,
       m.prepared_by_name, m.photos,
       count(a.student_id) filter (where a.present) as present,
       count(a.student_id) as total
from public.meetings m
left join public.attendance a on a.meeting_id = m.id
group by m.id;

-- Per-student attendance per component and year (low-attendance alerts, class analysis).
create view public.student_attendance_summary with (security_invoker = true) as
select a.school_id, m.year, a.student_id, u.component,
       count(*) filter (where a.present) as present,
       count(*) as total
from public.attendance a
join public.meetings m on m.id = a.meeting_id
join public.units u on u.id = m.unit_id
group by a.school_id, m.year, a.student_id, u.component;

revoke all on function public.create_school, public.accept_invites, public.save_meeting,
  public.save_program, public.import_students, public.promote_year from public, anon;
grant execute on function public.create_school, public.accept_invites, public.save_meeting,
  public.save_program, public.import_students, public.promote_year to authenticated;
grant select on public.meeting_summary, public.student_attendance_summary to authenticated;
