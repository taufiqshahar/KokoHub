-- PAJSK co-curricular scoring.
--
-- Scores are computed by the app from records that already exist (memberships,
-- attendance, OPR levels and placements). The database stores only the two
-- things those records cannot supply:
--   1. pajsk_rubrics     — the school's marking table for a year, and whether
--                          staff have confirmed it against the KPM guideline.
--   2. pajsk_assessments — the advisor's hand-assessed marks (komitmen, sumbangan).
-- Keeping the rubric as data means a KPM revision is a settings change, not a
-- software release, and past years keep the table they were marked with.

-- ---------------------------------------------------------------------------
-- Rubric per school and year
-- ---------------------------------------------------------------------------
create table public.pajsk_rubrics (
  id           uuid primary key default gen_random_uuid(),
  school_id    uuid not null references public.schools (id) on delete cascade,
  year         smallint not null check (year between 2020 and 2100),
  rubric       jsonb not null check (
                 jsonb_typeof(rubric) = 'object'
                 and rubric ->> 'version' = '1'
                 and jsonb_typeof(rubric -> 'max') = 'object'
                 and pg_column_size(rubric) <= 16384),
  confirmed_at timestamptz,
  confirmed_by uuid,
  updated_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (school_id, year),
  check ((confirmed_at is null) = (confirmed_by is null))
);

create trigger pajsk_rubrics_touch before update on public.pajsk_rubrics
  for each row execute function app.touch_updated_at();
create trigger pajsk_rubrics_audit after insert or update or delete on public.pajsk_rubrics
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Advisor assessment per student, component and year
-- ---------------------------------------------------------------------------
create table public.pajsk_assessments (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null,
  year        smallint not null check (year between 2020 and 2100),
  student_id  uuid not null,
  component   public.component not null check (component <> 'RS'),
  -- null = not assessed yet (shown as a gap, scored 0). The rubric caps the
  -- value when scoring; the bound here only rejects nonsense.
  komitmen    smallint check (komitmen between 0 and 20),
  sumbangan   smallint check (sumbangan between 0 and 20),
  note        text not null default '' check (char_length(note) <= 300),
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (student_id, year, component),
  foreign key (school_id, student_id) references public.students (school_id, id) on delete cascade
);
create index pajsk_assessments_school_year_idx on public.pajsk_assessments (school_id, year);

create trigger pajsk_assessments_touch before update on public.pajsk_assessments
  for each row execute function app.touch_updated_at();
create trigger pajsk_assessments_audit after insert or update or delete on public.pajsk_assessments
  for each row execute function app.audit();
-- Same rule as reports: new rows need an active subscription, corrections do not.
create trigger pajsk_assessments_require_subscription before insert on public.pajsk_assessments
  for each row execute function app.require_subscription();

-- ---------------------------------------------------------------------------
-- RLS: every member reads (scores are shown to teachers), writes only via RPC.
-- ---------------------------------------------------------------------------
alter table public.pajsk_rubrics enable row level security;
alter table public.pajsk_assessments enable row level security;
create policy pajsk_rubrics_select on public.pajsk_rubrics for select to authenticated
  using (app.is_member(school_id));
create policy pajsk_assessments_select on public.pajsk_assessments for select to authenticated
  using (app.is_member(school_id));
revoke all on public.pajsk_rubrics, public.pajsk_assessments from anon, authenticated;
grant select on public.pajsk_rubrics, public.pajsk_assessments to authenticated;

-- ---------------------------------------------------------------------------
-- save_pajsk_rubric: staff only. Any edit clears the confirmation unless the
-- same call confirms it, so a confirmed rubric always means "this exact table".
-- ---------------------------------------------------------------------------
create function public.save_pajsk_rubric(p_school uuid, p_year smallint, p_rubric jsonb, p_confirm boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not app.is_staff(p_school) then
    raise exception 'Hanya PK atau Setiausaha Kokurikulum boleh menukar rubrik PAJSK.' using errcode = '42501';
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
-- save_pajsk_assessments: batch save from the unit grid, all-or-nothing.
-- Allowed: staff, or the advisor of the unit the student belongs to for that
-- component and year. A student with no membership there (OPR-only) is staff-only.
-- p_rows: [{student_id, component, komitmen|null, sumbangan|null, note}]
-- ---------------------------------------------------------------------------
create function public.save_pajsk_assessments(p_school uuid, p_year smallint, p_rows jsonb)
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

    update public.pajsk_assessments set komitmen = v_k, sumbangan = v_s, note = v_note, updated_by = v_uid
    where student_id = v_stu and year = p_year and component = v_comp;
    if not found then
      insert into public.pajsk_assessments (school_id, year, student_id, component, komitmen, sumbangan, note, updated_by)
      values (p_school, p_year, v_stu, v_comp, v_k, v_s, v_note, v_uid);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.save_pajsk_rubric, public.save_pajsk_assessments from public, anon, authenticated;
grant execute on function public.save_pajsk_rubric, public.save_pajsk_assessments to authenticated;
