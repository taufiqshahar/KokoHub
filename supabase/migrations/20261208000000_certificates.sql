-- Sijil penyertaan / pencapaian with public QR verification.
--
-- A certificate is an immutable snapshot of what was printed (name, class,
-- programme, placement, dates): fixing a typo in the OPR later must not
-- silently change a certificate already handed to a student. To correct one,
-- staff revoke it and issue again (new serial, new QR).
--
-- Anyone holding the paper can check it: the QR carries a 122-bit random token
-- (unguessable, not enumerable) and verify_certificate() returns only what is
-- already printed on the certificate, plus whether it is still valid.

-- Names printed on certificates (and available to other documents).
alter table public.schools
  add column principal_name text check (char_length(principal_name) <= 120),
  add column coco_head_name text check (char_length(coco_head_name) <= 120);
grant update (principal_name, coco_head_name) on public.schools to authenticated;

create type public.certificate_kind as enum ('penyertaan', 'pencapaian');

create table public.certificates (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null references public.schools (id) on delete cascade,
  -- Links are informational; the snapshot below is what the certificate says.
  program_id     uuid references public.programs (id) on delete set null,
  student_id     uuid references public.students (id) on delete set null,
  subject_key    text not null,     -- 'penyertaan' or 'A:<placement>|<category>|<event>'
  kind           public.certificate_kind not null,
  year           smallint not null,
  seq            integer not null check (seq > 0),
  serial         text not null,
  token          text not null unique default replace(gen_random_uuid()::text, '-', '')
                 check (token ~ '^[0-9a-f]{32}$'),
  -- snapshot
  school_name    text not null,
  student_name   text not null,
  class_name     text not null,
  program_name   text not null,
  program_level  public.program_level not null,
  placement      public.placement,
  category       text,
  event          text,
  start_date     date not null,
  end_date       date,
  venue          text not null,
  -- lifecycle
  issued_by      uuid,
  issued_at      timestamptz not null default now(),
  revoked_at     timestamptz,
  revoked_by     uuid,
  revoked_reason text check (char_length(revoked_reason) <= 200),
  unique (school_id, year, seq),
  check ((kind = 'pencapaian') = (placement is not null)),
  check ((revoked_at is null) = (revoked_reason is null))
);
-- One valid certificate per student, programme and achievement; revoked ones stay for the record.
create unique index certificates_one_active on public.certificates (program_id, student_id, subject_key)
  where revoked_at is null;
create index certificates_school_program_idx on public.certificates (school_id, program_id);

create trigger certificates_audit after insert or update or delete on public.certificates
  for each row execute function app.audit();
create trigger certificates_require_subscription before insert on public.certificates
  for each row execute function app.require_subscription();

alter table public.certificates enable row level security;
create policy certificates_select on public.certificates for select to authenticated
  using (app.is_member(school_id));
revoke all on public.certificates from anon, authenticated;
grant select on public.certificates to authenticated;

-- ---------------------------------------------------------------------------
-- issue_certificates: idempotent. Winners get one certificate per placement;
-- other participants get a participation certificate. Returns how many are new.
-- ---------------------------------------------------------------------------
create function public.issue_certificates(p_program uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_prog   public.programs;
  v_school public.schools;
  v_uid    uuid := (select auth.uid());
  v_seq    integer;
  v_new    integer;
begin
  select * into v_prog from public.programs where id = p_program;
  if not found then
    raise exception 'Program tidak dijumpai.' using errcode = 'P0002';
  end if;
  if not (app.can_manage_program(p_program) or exists (
      select 1 from public.program_teachers pt
      join public.teachers t on t.id = pt.teacher_id
      where pt.program_id = p_program and t.user_id = v_uid and app.is_member(v_prog.school_id))) then
    raise exception 'Anda tiada kebenaran untuk menjana sijil program ini.' using errcode = '42501';
  end if;
  select * into v_school from public.schools where id = v_prog.school_id;

  -- Serials are per school and year; serialise concurrent issuers.
  perform pg_advisory_xact_lock(hashtext('kokohub-certificates:' || v_prog.school_id::text));
  select coalesce(max(seq), 0) into v_seq
  from public.certificates where school_id = v_prog.school_id and year = v_prog.year;

  with winners as (
    -- grouped: the same placement listed twice for one student yields one certificate
    select s.student_id, a.placement, a.category, a.event, min(a.sort) as sort,
           'A:' || a.placement::text || '|' || coalesce(a.category, '') || '|' || coalesce(a.event, '') as subject_key
    from public.achievements a
    join public.achievement_students s on s.achievement_id = a.id
    where a.program_id = p_program and a.placement <> 'penyertaan'
    group by s.student_id, a.placement, a.category, a.event
  ),
  wanted as (
    select student_id, 'pencapaian'::public.certificate_kind as kind, placement, category, event, subject_key, sort
    from winners
    union all
    select pp.student_id, 'penyertaan', null, null, null, 'penyertaan', 32767
    from public.program_participants pp
    where pp.program_id = p_program
      and not exists (select 1 from winners w where w.student_id = pp.student_id)
  ),
  missing as (
    select w.*, st.name as student_name, st.class_name,
           row_number() over (order by w.sort, w.kind desc, st.class_name, st.name, w.subject_key) as rn
    from wanted w
    join public.students st on st.id = w.student_id
    where not exists (
      select 1 from public.certificates c
      where c.program_id = p_program and c.student_id = w.student_id
        and c.subject_key = w.subject_key and c.revoked_at is null)
  ),
  ins as (
    insert into public.certificates (school_id, program_id, student_id, subject_key, kind, year, seq, serial,
      school_name, student_name, class_name, program_name, program_level, placement, category, event,
      start_date, end_date, venue, issued_by)
    select v_prog.school_id, p_program, m.student_id, m.subject_key, m.kind, v_prog.year, v_seq + m.rn,
           'SJL-' || v_prog.year || '-' || lpad((v_seq + m.rn)::text, 4, '0'),
           v_school.name, m.student_name, m.class_name, v_prog.name, v_prog.level, m.placement, m.category, m.event,
           v_prog.start_date, v_prog.end_date, v_prog.venue, v_uid
    from missing m
    returning 1
  )
  select count(*) into v_new from ins;
  return v_new;
end $$;

-- ---------------------------------------------------------------------------
-- revoke_certificate: staff only, with a reason (kept internal).
-- ---------------------------------------------------------------------------
create function public.revoke_certificate(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_school uuid;
begin
  select school_id into v_school from public.certificates where id = p_id and revoked_at is null for update;
  if v_school is null or not app.is_staff(v_school) then
    raise exception 'Sijil tidak dijumpai atau anda tiada kebenaran.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Nyatakan sebab pembatalan.' using errcode = '22023';
  end if;
  update public.certificates
     set revoked_at = now(), revoked_by = (select auth.uid()), revoked_reason = left(btrim(p_reason), 200)
   where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- verify_certificate: public (anon). Only what is printed on the certificate.
-- ---------------------------------------------------------------------------
create function public.verify_certificate(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'serial', c.serial, 'kind', c.kind, 'school_name', c.school_name, 'student_name', c.student_name,
    'class_name', c.class_name, 'program_name', c.program_name, 'program_level', c.program_level,
    'placement', c.placement, 'category', c.category, 'event', c.event,
    'start_date', c.start_date, 'end_date', c.end_date, 'venue', c.venue,
    'issued_at', c.issued_at, 'revoked', c.revoked_at is not null, 'revoked_at', c.revoked_at)
  from public.certificates c
  where p_token ~ '^[0-9a-f]{32}$' and c.token = p_token;
$$;

grant usage on schema public to anon;
revoke all on function public.issue_certificates, public.revoke_certificate, public.verify_certificate
  from public, anon, authenticated;
grant execute on function public.issue_certificates, public.revoke_certificate to authenticated;
grant execute on function public.verify_certificate to anon, authenticated;
