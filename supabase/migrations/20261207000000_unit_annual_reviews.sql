-- Laporan Tahunan Unit: the advisor's written review for one unit and year.
-- Everything else in the annual report (members, meetings, attendance,
-- programmes, achievements) is derived from existing records at print time,
-- so this table only stores what a teacher has to write by hand.
--
-- Workflow: draf → dihantar (advisor submits) → disahkan (PK / Setiausaha verifies).
-- Only staff may verify, and a verified review is frozen for advisors until
-- staff reopen it, so the printed, signed copy matches what is stored.

create table public.unit_annual_reviews (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null,
  unit_id     uuid not null,
  year        smallint not null check (year between 2020 and 2100),
  strengths   text not null default '' check (char_length(strengths) <= 1200),
  challenges  text not null default '' check (char_length(challenges) <= 1200),
  plans       text not null default '' check (char_length(plans) <= 1200),
  status      public.report_status not null default 'draf',
  verified_by uuid,
  verified_at timestamptz,
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (unit_id, year),
  foreign key (school_id, unit_id) references public.units (school_id, id) on delete cascade
);
create index unit_annual_reviews_school_year_idx on public.unit_annual_reviews (school_id, year);

create trigger unit_annual_reviews_touch before update on public.unit_annual_reviews
  for each row execute function app.touch_updated_at();
create trigger unit_annual_reviews_audit after insert or update or delete on public.unit_annual_reviews
  for each row execute function app.audit();
-- New content is refused once the subscription has lapsed; editing an existing
-- review stays possible (the RPC updates first and only inserts when missing).
create trigger unit_annual_reviews_require_subscription before insert on public.unit_annual_reviews
  for each row execute function app.require_subscription();

alter table public.unit_annual_reviews enable row level security;
create policy unit_reviews_select on public.unit_annual_reviews for select to authenticated
  using (app.is_member(school_id));
create policy unit_reviews_delete on public.unit_annual_reviews for delete to authenticated
  using (app.is_staff(school_id));
-- Writes go through save_unit_review (verification rules live there).
revoke all on public.unit_annual_reviews from anon, authenticated;
grant select, delete on public.unit_annual_reviews to authenticated;

-- ---------------------------------------------------------------------------
-- save_unit_review: upsert with the verification rules.
-- ---------------------------------------------------------------------------
create function public.save_unit_review(
  p_unit uuid, p_year smallint, p_strengths text, p_challenges text, p_plans text, p_status public.report_status
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_school uuid;
  v_staff  boolean;
  v_row    public.unit_annual_reviews;
  v_uid    uuid := (select auth.uid());
begin
  select u.school_id into v_school from public.units u where u.id = p_unit;
  if v_school is null or not app.can_manage_unit(p_unit) then
    raise exception 'Anda tiada kebenaran untuk unit ini.' using errcode = '42501';
  end if;
  v_staff := app.is_staff(v_school);
  if p_status is null then p_status := 'draf'; end if;
  if p_status = 'disahkan' and not v_staff then
    raise exception 'Hanya PK atau Setiausaha Kokurikulum boleh mengesahkan laporan tahunan.' using errcode = '42501';
  end if;
  if p_status <> 'draf'
     and char_length(btrim(coalesce(p_strengths, ''))) < 10
     and char_length(btrim(coalesce(p_challenges, ''))) < 10
     and char_length(btrim(coalesce(p_plans, ''))) < 10 then
    raise exception 'Isi sekurang-kurangnya satu ulasan (min. 10 aksara) sebelum menghantar.' using errcode = '22023';
  end if;

  select * into v_row from public.unit_annual_reviews r where r.unit_id = p_unit and r.year = p_year for update;
  if found then
    if v_row.status = 'disahkan' and not v_staff then
      raise exception 'Laporan tahunan ini telah disahkan. Minta PK membukanya semula untuk dipinda.' using errcode = '42501';
    end if;
    update public.unit_annual_reviews set
      strengths   = btrim(coalesce(p_strengths, '')),
      challenges  = btrim(coalesce(p_challenges, '')),
      plans       = btrim(coalesce(p_plans, '')),
      status      = p_status,
      verified_by = case when p_status = 'disahkan' then coalesce(case when v_row.status = 'disahkan' then v_row.verified_by end, v_uid) end,
      verified_at = case when p_status = 'disahkan' then coalesce(case when v_row.status = 'disahkan' then v_row.verified_at end, now()) end,
      updated_by  = v_uid
    where id = v_row.id;
    return v_row.id;
  end if;

  insert into public.unit_annual_reviews
    (school_id, unit_id, year, strengths, challenges, plans, status, verified_by, verified_at, created_by, updated_by)
  values
    (v_school, p_unit, p_year, btrim(coalesce(p_strengths, '')), btrim(coalesce(p_challenges, '')), btrim(coalesce(p_plans, '')),
     p_status, case when p_status = 'disahkan' then v_uid end, case when p_status = 'disahkan' then now() end, v_uid, v_uid)
  returning id into v_row.id;
  return v_row.id;
end $$;

revoke all on function public.save_unit_review from public, anon, authenticated;
grant execute on function public.save_unit_review to authenticated;
