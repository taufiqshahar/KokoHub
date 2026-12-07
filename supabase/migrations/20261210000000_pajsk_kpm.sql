-- PAJSK aligned with the KPM guideline (PAJSK-SM), plus the Pro plan.
--
--   1. Rubric format 2 (the KPM tables). Format-1 rubrics held unverified values:
--      their confirmation is cleared so staff re-confirm against the new tables.
--   2. pajsk_assessments.aktif — the advisor marks an ordinary member as
--      "ahli aktif" (4 marks instead of 2, KPM Jadual 3–6).
--   3. program_participants.involvement — jenis penglibatan I/II/III per student
--      (KPM 3.1.2), so a supporter is not scored like an athlete.
--   4. pajsk_extras — ekstra kurikulum (KPM 3.2): one highest element per student
--      and year, added to the converted score.
--   5. Pro plan: confirming a rubric (and so printing slips without the DRAF mark)
--      needs Pro, PPD or a running trial. Computing, assessing and exporting
--      stay open to every plan: the school's data is never held hostage.

-- ---------------------------------------------------------------------------
-- 1. Rubric format 2
-- ---------------------------------------------------------------------------
alter table public.pajsk_rubrics drop constraint pajsk_rubrics_rubric_check;
alter table public.pajsk_rubrics add constraint pajsk_rubrics_rubric_check check (
  jsonb_typeof(rubric) = 'object'
  and rubric ->> 'version' in ('1', '2')
  and jsonb_typeof(rubric -> 'max') = 'object'
  and pg_column_size(rubric) <= 32768);

update public.pajsk_rubrics set confirmed_at = null, confirmed_by = null
where rubric ->> 'version' = '1' and confirmed_at is not null;

-- ---------------------------------------------------------------------------
-- 5 (needed by the RPCs below). Pro entitlement — mirrored by hasProFeatures().
-- ---------------------------------------------------------------------------
create function app.pajsk_official_allowed(p_school uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan in ('trial', 'pro', 'ppd') and app.subscription_state(s.id) <> 'expired'
    from public.schools s where s.id = p_school), false);
$$;
revoke all on function app.pajsk_official_allowed from public, anon;
grant execute on function app.pajsk_official_allowed to authenticated;

insert into public.billing_plans (code, tier, name, description, period_months, price_cents, sort) values
  ('pro-1y', 'pro', 'Pro · 1 tahun',
   'Semua modul teras + markah PAJSK rasmi: rubrik KPM disahkan dan slip tanpa tanda DRAF.', 12, 44900, 3),
  ('pro-3y', 'pro', 'Pro · 3 tahun',
   'Pelan Pro untuk 3 tahun — jimat RM248 berbanding bayaran tahunan.', 36, 109900, 4)
on conflict (code) do nothing;

create or replace function public.save_pajsk_rubric(p_school uuid, p_year smallint, p_rubric jsonb, p_confirm boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not app.is_staff(p_school) then
    raise exception 'Hanya PK atau Setiausaha Kokurikulum boleh menukar rubrik PAJSK.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rubric) is distinct from 'object' or p_rubric ->> 'version' is distinct from '2' then
    raise exception 'Format rubrik tidak sah. Muat semula halaman dan cuba lagi.' using errcode = '22023';
  end if;
  if p_confirm and not app.pajsk_official_allowed(p_school) then
    raise exception 'Pengesahan rubrik PAJSK tersedia dalam Pelan Pro. Rubrik disimpan sebagai draf.'
      using errcode = 'KH403';
  end if;
  update public.pajsk_rubrics set
    rubric       = p_rubric,
    confirmed_at = case when p_confirm then now() end,
    confirmed_by = case when p_confirm then v_uid end,
    updated_by   = v_uid
  where school_id = p_school and year = p_year;
  if not found then
    insert into public.pajsk_rubrics (school_id, year, rubric, confirmed_at, confirmed_by, updated_by)
    values (p_school, p_year, p_rubric, case when p_confirm then now() end, case when p_confirm then v_uid end, v_uid);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Ahli aktif
-- ---------------------------------------------------------------------------
alter table public.pajsk_assessments add column aktif boolean not null default false;

create or replace function public.save_pajsk_assessments(p_school uuid, p_year smallint, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_staff boolean := app.is_staff(p_school);
  v_row   jsonb;
  v_stu   uuid;
  v_comp  public.component;
  v_unit  uuid;
  v_k     smallint;
  v_s     smallint;
  v_a     boolean;
  v_note  text;
  v_n     integer := 0;
begin
  if not app.is_member(p_school) then
    raise exception 'Anda tiada kebenaran untuk sekolah ini.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Data penilaian tidak sah.' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_stu  := (v_row ->> 'student_id')::uuid;
    v_comp := (v_row ->> 'component')::public.component;
    v_k    := nullif(v_row ->> 'komitmen', '')::smallint;
    v_s    := nullif(v_row ->> 'sumbangan', '')::smallint;
    v_a    := coalesce((v_row ->> 'aktif')::boolean, false);
    v_note := btrim(coalesce(v_row ->> 'note', ''));

    if not exists (select 1 from public.students s where s.id = v_stu and s.school_id = p_school) then
      raise exception 'Murid tidak dijumpai di sekolah ini.' using errcode = '23503';
    end if;
    if not v_staff then
      v_unit := null;  -- not carried over from the previous row
      select m.unit_id into v_unit from public.memberships m
      where m.student_id = v_stu and m.year = p_year and m.component = v_comp;
      if v_unit is null or not app.can_manage_unit(v_unit) then
        raise exception 'Anda hanya boleh menilai ahli unit yang anda nasihati.' using errcode = '42501';
      end if;
    end if;

    update public.pajsk_assessments set komitmen = v_k, sumbangan = v_s, aktif = v_a, note = v_note, updated_by = v_uid
    where student_id = v_stu and year = p_year and component = v_comp;
    if not found then
      insert into public.pajsk_assessments (school_id, year, student_id, component, komitmen, sumbangan, aktif, note, updated_by)
      values (p_school, p_year, v_stu, v_comp, v_k, v_s, v_a, v_note, v_uid);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Jenis penglibatan per OPR participant
-- ---------------------------------------------------------------------------
alter table public.program_participants
  add column involvement smallint not null default 1 check (involvement between 1 and 3);

-- Same as before, plus p.involvement: {"<student id>": 1|2|3}. Absent or invalid = 1.
create or replace function public.save_program(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_school uuid := (p ->> 'school_id')::uuid;
  v_inv    jsonb := case when jsonb_typeof(p -> 'involvement') = 'object' then p -> 'involvement' else '{}'::jsonb end;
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
  insert into public.program_participants (school_id, program_id, student_id, involvement)
  select v_school, v_id, s::uuid, case when v_inv ->> s in ('1', '2', '3') then (v_inv ->> s)::smallint else 1 end
  from (select distinct x as s from jsonb_array_elements_text(coalesce(p -> 'participant_ids', '[]'::jsonb)) as x) ids;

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

    -- Achievers are always participants, and placed competitors took part as jenis I.
    insert into public.program_participants (school_id, program_id, student_id, involvement)
    select distinct v_school, v_id, s::uuid, 1
    from jsonb_array_elements_text(coalesce(a -> 'student_ids', '[]'::jsonb)) as s
    on conflict (program_id, student_id) do update set involvement = 1;
  end loop;

  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Ekstra kurikulum
-- ---------------------------------------------------------------------------
create table public.pajsk_extras (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null,
  year        smallint not null check (year between 2020 and 2100),
  student_id  uuid not null,
  element     text not null check (element in
                ('perkhidmatan', 'anugerah_khas', 'khidmat_masyarakat', 'nilam', 'timss_pisa', 'tugas_khas')),
  marks       smallint not null check (marks between 0 and 20),   -- the rubric caps it (KPM: 10)
  note        text not null default '' check (char_length(note) <= 300),
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (student_id, year),
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade
);
create index pajsk_extras_school_year_idx on public.pajsk_extras (school_id, year);

create trigger pajsk_extras_touch before update on public.pajsk_extras
  for each row execute function app.touch_updated_at();
create trigger pajsk_extras_audit after insert or update or delete on public.pajsk_extras
  for each row execute function app.audit();
create trigger pajsk_extras_require_subscription before insert on public.pajsk_extras
  for each row execute function app.require_subscription();

alter table public.pajsk_extras enable row level security;
create policy pajsk_extras_select on public.pajsk_extras for select to authenticated
  using (app.is_member(school_id));
revoke all on public.pajsk_extras from anon, authenticated;
grant select on public.pajsk_extras to authenticated;

-- Staff only (ekstra kurikulum is school-wide, not tied to a unit). All-or-nothing.
-- p_rows: [{student_id, element|null, marks, note}] — element null removes the entry.
create function public.save_pajsk_extras(p_school uuid, p_year smallint, p_rows jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_row  jsonb;
  v_stu  uuid;
  v_el   text;
  v_m    smallint;
  v_note text;
  v_n    integer := 0;
begin
  if not app.is_staff(p_school) then
    raise exception 'Hanya PK atau Setiausaha Kokurikulum boleh merekod ekstra kurikulum.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Data ekstra kurikulum tidak sah.' using errcode = '22023';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_stu  := (v_row ->> 'student_id')::uuid;
    v_el   := nullif(v_row ->> 'element', '');
    v_note := btrim(coalesce(v_row ->> 'note', ''));
    if not exists (select 1 from public.students s where s.id = v_stu and s.school_id = p_school) then
      raise exception 'Murid tidak dijumpai di sekolah ini.' using errcode = '23503';
    end if;
    if v_el is null then
      delete from public.pajsk_extras where student_id = v_stu and year = p_year;
    else
      v_m := (v_row ->> 'marks')::smallint;
      update public.pajsk_extras set element = v_el, marks = v_m, note = v_note, updated_by = v_uid
      where student_id = v_stu and year = p_year;
      if not found then
        insert into public.pajsk_extras (school_id, year, student_id, element, marks, note, updated_by)
        values (p_school, p_year, v_stu, v_el, v_m, v_note, v_uid);
      end if;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.save_pajsk_extras from public, anon, authenticated;
grant execute on function public.save_pajsk_extras to authenticated;
