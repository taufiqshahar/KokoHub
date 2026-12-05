-- KokoHub — Row Level Security, role helpers and audit trail.
--
-- Role model (per school):
--   admin   : Setiausaha / Penyelaras Kokurikulum — full control incl. members & settings
--   pk      : Penolong Kanan Kokurikulum — full data control, cannot manage members
--   teacher : Guru penasihat — reads school data, writes reports for units they advise

-- ---------------------------------------------------------------------------
-- Helpers (SECURITY DEFINER so they can read school_members without recursion;
-- search_path pinned and every name schema-qualified).
-- ---------------------------------------------------------------------------
create function app.is_member(p_school uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.school_members m
    where m.school_id = p_school and m.user_id = (select auth.uid())
  );
$$;

create function app.has_role(p_school uuid, p_roles public.member_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.school_members m
    where m.school_id = p_school and m.user_id = (select auth.uid()) and m.role = any (p_roles)
  );
$$;

create function app.is_staff(p_school uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_role(p_school, array['admin', 'pk']::public.member_role[]);
$$;

-- Staff, or a teacher advising this unit (any year — advisors change yearly but
-- historical corrections by the same teacher are legitimate).
create function app.can_manage_unit(p_unit uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.units u
    where u.id = p_unit
      and (
        app.is_staff(u.school_id)
        or exists (
          select 1
          from public.unit_advisors a
          join public.teachers t on t.id = a.teacher_id
          join public.school_members m on m.school_id = t.school_id and m.user_id = t.user_id
          where a.unit_id = u.id and t.user_id = (select auth.uid())
        )
      )
  );
$$;

create function app.can_manage_meeting(p_meeting uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.meetings mt
    where mt.id = p_meeting and app.can_manage_unit(mt.unit_id)
  );
$$;

create function app.can_manage_program(p_program uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.programs p
    where p.id = p_program
      and (app.is_staff(p.school_id)
           or (p.created_by = (select auth.uid()) and app.is_member(p.school_id)))
  );
$$;

revoke all on all functions in schema app from public;
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere (deny-by-default)
-- ---------------------------------------------------------------------------
alter table public.schools              enable row level security;
alter table public.school_members       enable row level security;
alter table public.teachers             enable row level security;
alter table public.units                enable row level security;
alter table public.unit_advisors        enable row level security;
alter table public.students             enable row level security;
alter table public.student_identities   enable row level security;
alter table public.memberships          enable row level security;
alter table public.meetings             enable row level security;
alter table public.meeting_teachers     enable row level security;
alter table public.attendance           enable row level security;
alter table public.programs             enable row level security;
alter table public.program_teachers     enable row level security;
alter table public.program_participants enable row level security;
alter table public.achievements         enable row level security;
alter table public.achievement_students enable row level security;
alter table public.audit_log            enable row level security;

-- Schools: members read; admin updates. Creation only via create_school().
create policy schools_select on public.schools for select to authenticated
  using (app.is_member(id));
create policy schools_update on public.schools for update to authenticated
  using (app.has_role(id, array['admin']::public.member_role[]))
  with check (app.has_role(id, array['admin']::public.member_role[]));

-- Members: everyone in the school sees the roster; only admin manages it.
create policy members_select on public.school_members for select to authenticated
  using (app.is_member(school_id));
create policy members_write on public.school_members for all to authenticated
  using (app.has_role(school_id, array['admin']::public.member_role[]))
  with check (app.has_role(school_id, array['admin']::public.member_role[]));

-- Reference data written by staff, read by all members.
create policy teachers_select on public.teachers for select to authenticated using (app.is_member(school_id));
create policy teachers_write  on public.teachers for all to authenticated
  using (app.is_staff(school_id)) with check (app.is_staff(school_id));

create policy units_select on public.units for select to authenticated using (app.is_member(school_id));
create policy units_write  on public.units for all to authenticated
  using (app.is_staff(school_id)) with check (app.is_staff(school_id));

create policy advisors_select on public.unit_advisors for select to authenticated using (app.is_member(school_id));
create policy advisors_write  on public.unit_advisors for all to authenticated
  using (app.is_staff(school_id)) with check (app.is_staff(school_id));

create policy students_select on public.students for select to authenticated using (app.is_member(school_id));
create policy students_write  on public.students for all to authenticated
  using (app.is_staff(school_id)) with check (app.is_staff(school_id));

-- IC numbers: staff only (teachers never see MyKid numbers).
create policy identities_staff on public.student_identities for all to authenticated
  using (app.is_staff(school_id)) with check (app.is_staff(school_id));

-- Memberships: staff, or the unit's own advisor (positions / carta organisasi).
create policy memberships_select on public.memberships for select to authenticated using (app.is_member(school_id));
create policy memberships_write  on public.memberships for all to authenticated
  using (app.can_manage_unit(unit_id)) with check (app.can_manage_unit(unit_id));

-- Meetings: advisor of the unit or staff writes; members read.
create policy meetings_select on public.meetings for select to authenticated using (app.is_member(school_id));
create policy meetings_insert on public.meetings for insert to authenticated
  with check (app.can_manage_unit(unit_id) and created_by = (select auth.uid()));
create policy meetings_update on public.meetings for update to authenticated
  using (app.can_manage_unit(unit_id)) with check (app.can_manage_unit(unit_id));
create policy meetings_delete on public.meetings for delete to authenticated
  using (app.is_staff(school_id) or (created_by = (select auth.uid()) and status = 'draf'));

create policy meeting_teachers_select on public.meeting_teachers for select to authenticated using (app.is_member(school_id));
create policy meeting_teachers_write  on public.meeting_teachers for all to authenticated
  using (app.can_manage_meeting(meeting_id)) with check (app.can_manage_meeting(meeting_id));

create policy attendance_select on public.attendance for select to authenticated using (app.is_member(school_id));
create policy attendance_write  on public.attendance for all to authenticated
  using (app.can_manage_meeting(meeting_id)) with check (app.can_manage_meeting(meeting_id));

-- Programmes: any member may file an OPR; creator or staff may edit.
create policy programs_select on public.programs for select to authenticated using (app.is_member(school_id));
create policy programs_insert on public.programs for insert to authenticated
  with check (app.is_member(school_id) and created_by = (select auth.uid()));
create policy programs_update on public.programs for update to authenticated
  using (app.can_manage_program(id)) with check (app.can_manage_program(id));
create policy programs_delete on public.programs for delete to authenticated
  using (app.can_manage_program(id));

create policy program_teachers_select on public.program_teachers for select to authenticated using (app.is_member(school_id));
create policy program_teachers_write  on public.program_teachers for all to authenticated
  using (app.can_manage_program(program_id)) with check (app.can_manage_program(program_id));

create policy participants_select on public.program_participants for select to authenticated using (app.is_member(school_id));
create policy participants_write  on public.program_participants for all to authenticated
  using (app.can_manage_program(program_id)) with check (app.can_manage_program(program_id));

create policy achievements_select on public.achievements for select to authenticated using (app.is_member(school_id));
create policy achievements_write  on public.achievements for all to authenticated
  using (app.can_manage_program(program_id)) with check (app.can_manage_program(program_id));

create policy ach_students_select on public.achievement_students for select to authenticated using (app.is_member(school_id));
create policy ach_students_write  on public.achievement_students for all to authenticated
  using (exists (select 1 from public.achievements a where a.id = achievement_id and app.can_manage_program(a.program_id)))
  with check (exists (select 1 from public.achievements a where a.id = achievement_id and app.can_manage_program(a.program_id)));

-- Audit: staff read only; rows are written by trigger.
create policy audit_select on public.audit_log for select to authenticated using (app.is_staff(school_id));

-- ---------------------------------------------------------------------------
-- Guard: a school must always keep at least one admin.
-- ---------------------------------------------------------------------------
create function app.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin')
     and not exists (
       select 1 from public.school_members m
       where m.school_id = old.school_id and m.role = 'admin' and m.user_id <> old.user_id
     )
     and exists (select 1 from public.schools s where s.id = old.school_id)
  then
    raise exception 'Sekolah mesti mempunyai sekurang-kurangnya seorang pentadbir.'
      using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger members_keep_admin before update or delete on public.school_members
  for each row execute function app.keep_one_admin();

-- ---------------------------------------------------------------------------
-- Audit trigger
-- ---------------------------------------------------------------------------
create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record := coalesce(new, old);
begin
  -- Skip when the whole school is being deleted (cascade) — nothing to audit into.
  if not exists (select 1 from public.schools s where s.id = r.school_id) then
    return null;
  end if;
  insert into public.audit_log (school_id, actor, action, entity, entity_id)
  values (r.school_id, (select auth.uid()), tg_op, tg_table_name, r.id);
  return null;
end $$;

create trigger meetings_audit after insert or update or delete on public.meetings
  for each row execute function app.audit();
create trigger programs_audit after insert or update or delete on public.programs
  for each row execute function app.audit();
create trigger students_audit after insert or update or delete on public.students
  for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Grants for the Data API roles (RLS still decides row access)
-- ---------------------------------------------------------------------------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
revoke insert, delete on public.schools from authenticated;
revoke all on all tables in schema public from anon;
