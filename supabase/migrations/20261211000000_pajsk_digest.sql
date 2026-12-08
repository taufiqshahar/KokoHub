-- KokoHub — monthly PAJSK digest e-mail to the school's admin and PK.
--
-- "This month: 12 students can move up a grade with one action." The digest reuses the
-- billing e-mail outbox (dedupe, SKIP LOCKED claim, retries) and is built by the
-- billing-notify Edge Function, which runs the SAME PAJSK engine as the web app
-- (src/domain), so the e-mail and the "Peluang naik gred" tab always agree.
--
-- Flow, per run of billing-notify:
--   1. pajsk_digest_due()       → schools owed this month's digest (none outside 08:00–19:59 MYT)
--   2. pajsk_digest_input()     → that school's records, in the engine's shape
--   3. pajsk_digest_enqueue()   → one outbox row per school per month; a 'skipped' row when
--                                 there is nothing worth sending, so the school is not
--                                 recomputed every 15 minutes for the rest of the month
--
-- Opt-out: schools.pajsk_digest (Tetapan). Sent March–November only (the school year's
-- assessed months), never to a locked (expired) school.

alter table public.schools add column pajsk_digest boolean not null default true;
grant update (pajsk_digest) on public.schools to authenticated;   -- rows: policy schools_update (admin)

alter table public.billing_notifications drop constraint billing_notifications_kind_check;
alter table public.billing_notifications add constraint billing_notifications_kind_check check (kind in (
  'expiry_14', 'expiry_7', 'expiry_1', 'expired', 'lock_7', 'locked', 'payment_receipt', 'pajsk_digest'));

-- The stale-expiry skip is about renewal REMINDERS only. Before this migration it also
-- caught any future kind, which would have skipped every digest (expires_at is null).
create or replace function public.billing_claim_notifications(p_limit integer default 50, p_now timestamptz default now())
returns setof public.billing_notifications
language plpgsql security definer set search_path = '' as $$
begin
  -- A reminder about an expiry date that has since changed (renewed) is obsolete.
  update public.billing_notifications n
     set status = 'skipped', last_error = 'Langganan telah berubah sebelum e-mel dihantar'
    from public.schools s
   where n.school_id = s.id
     and n.kind in ('expiry_14', 'expiry_7', 'expiry_1', 'expired', 'lock_7', 'locked')
     and (n.status in ('pending', 'failed')
          or (n.status = 'sending' and n.claimed_at < p_now - interval '30 minutes'))  -- never one mid-send
     and n.expires_at is distinct from s.plan_expires_at;

  -- A digest the school switched off (or that is from an earlier month) is no longer wanted.
  update public.billing_notifications n
     set status = 'skipped', last_error = 'Laporan bulanan PAJSK dimatikan atau sudah lapuk'
    from public.schools s
   where n.school_id = s.id and n.kind = 'pajsk_digest'
     and (n.status in ('pending', 'failed')
          or (n.status = 'sending' and n.claimed_at < p_now - interval '30 minutes'))
     and (not s.pajsk_digest or n.created_at < p_now - interval '3 days');

  return query
  update public.billing_notifications n
     set status = 'sending', attempts = n.attempts + 1, claimed_at = p_now
   where n.id in (
     select q.id from public.billing_notifications q
      where q.attempts < 5
        and (q.status = 'pending'
             -- back-off: 15 min × attempts since the last try
             or (q.status = 'failed' and q.claimed_at < p_now - make_interval(mins => 15 * q.attempts))
             -- sender crashed mid-send
             or (q.status = 'sending' and q.claimed_at < p_now - interval '30 minutes'))
      order by q.created_at
      limit greatest(1, least(p_limit, 200))
      for update skip locked)
  returning n.*;
end $$;

-- Month key in Malaysia time: the digest for "Mac 2027" is pajsk_digest:<school>:2027-03.
create function app.pajsk_digest_month(p_now timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_now at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM');
$$;

-- ---------------------------------------------------------------------------
-- 1. Schools owed this month's digest
-- ---------------------------------------------------------------------------
create function public.pajsk_digest_due(p_now timestamptz default now(), p_limit integer default 20)
returns table (school_id uuid, school_name text, year smallint, month text, pro boolean, recipients text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Kuala_Lumpur';
begin
  if extract(hour from v_local) not between 8 and 19
     or extract(month from v_local) not between 3 and 11 then
    return;
  end if;

  return query
  select s.id, s.name, s.current_year, app.pajsk_digest_month(p_now),
         -- mirrors app.pajsk_official_allowed, at p_now rather than now()
         s.plan in ('trial', 'pro', 'ppd') and (s.plan_expires_at is null or p_now <= s.plan_expires_at + interval '14 days'),
         app.billing_recipients(s.id)
  from public.schools s
  where s.pajsk_digest
    -- locked (expired past grace) schools get renewal e-mails, not this one
    and (s.plan_expires_at is null or p_now <= s.plan_expires_at + interval '14 days')
    and not exists (
      select 1 from public.billing_notifications n
      where n.dedupe_key = 'pajsk_digest:' || s.id || ':' || app.pajsk_digest_month(p_now))
  order by s.id
  limit greatest(1, least(p_limit, 100));
end $$;

-- ---------------------------------------------------------------------------
-- 2. One school's PAJSK records for a year, in the engine's (camelCase) shape.
--    Reads base tables, not the security_invoker views: the caller is the service role.
-- ---------------------------------------------------------------------------
create function public.pajsk_digest_input(p_school uuid, p_year smallint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rubrics', coalesce((
      select jsonb_agg(jsonb_build_object('year', r.year, 'rubric', r.rubric, 'confirmedAt', r.confirmed_at))
      from public.pajsk_rubrics r where r.school_id = p_school and r.year <= p_year), '[]'),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'className', s.class_name) order by s.class_name, s.name)
      from public.students s where s.school_id = p_school and s.status = 'aktif'), '[]'),
    'units', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'component', u.component, 'name', u.name, 'active', u.active))
      from public.units u where u.school_id = p_school), '[]'),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object('studentId', m.student_id, 'unitId', m.unit_id,
                                          'component', m.component, 'position', m.position))
      from public.memberships m where m.school_id = p_school and m.year = p_year), '[]'),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('studentId', x.student_id, 'component', x.component,
                                          'present', x.present, 'total', x.total))
      from (select a.student_id, u.component,
                   count(*) filter (where a.present) as present, count(*) as total
            from public.attendance a
            join public.meetings mt on mt.id = a.meeting_id
            join public.units u on u.id = mt.unit_id
            where a.school_id = p_school and mt.year = p_year
            group by a.student_id, u.component) x), '[]'),
    'programs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'level', p.level, 'component', p.component, 'unitId', p.unit_id,
        'participantIds', coalesce((select jsonb_agg(pp.student_id) from public.program_participants pp
                                    where pp.program_id = p.id), '[]'),
        'involvement', coalesce((select jsonb_object_agg(pp.student_id, pp.involvement) from public.program_participants pp
                                 where pp.program_id = p.id and pp.involvement <> 1), '{}'),
        'achievements', coalesce((
          select jsonb_agg(jsonb_build_object('placement', a.placement,
            'studentIds', coalesce((select jsonb_agg(ast.student_id) from public.achievement_students ast
                                    where ast.achievement_id = a.id), '[]')) order by a.sort)
          from public.achievements a where a.program_id = p.id), '[]')))
      from public.programs p where p.school_id = p_school and p.year = p_year), '[]'),
    'assessments', coalesce((
      select jsonb_agg(jsonb_build_object('studentId', a.student_id, 'component', a.component,
                                          'komitmen', a.komitmen, 'sumbangan', a.sumbangan, 'aktif', a.aktif))
      from public.pajsk_assessments a where a.school_id = p_school and a.year = p_year), '[]'),
    'extras', coalesce((
      select jsonb_agg(jsonb_build_object('studentId', e.student_id, 'element', e.element, 'marks', e.marks))
      from public.pajsk_extras e where e.school_id = p_school and e.year = p_year), '[]'));
$$;

-- ---------------------------------------------------------------------------
-- 3. Record this month's digest: pending to send, or skipped with the reason.
--    Returns false when the month already has a row (concurrent run).
-- ---------------------------------------------------------------------------
create function public.pajsk_digest_enqueue(
  p_school uuid, p_month text, p_payload jsonb, p_skip_reason text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_to   text[];
  v_skip text := nullif(btrim(p_skip_reason), '');
begin
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Bulan tidak sah: %', p_month using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or pg_column_size(p_payload) > 65536 then
    raise exception 'Kandungan laporan tidak sah.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.schools where id = p_school) then
    raise exception 'Sekolah tidak dijumpai.' using errcode = '23503';
  end if;

  v_to := app.billing_recipients(p_school);
  if v_skip is null and cardinality(v_to) = 0 then
    v_skip := 'Tiada e-mel pentadbir / PK yang sah';
  end if;

  insert into public.billing_notifications (school_id, kind, dedupe_key, payload, recipients, status, last_error)
  values (p_school, 'pajsk_digest', 'pajsk_digest:' || p_school || ':' || p_month, p_payload, v_to,
          case when v_skip is null then 'pending'::public.notification_status else 'skipped' end,
          left(v_skip, 500))
  on conflict (dedupe_key) do nothing;
  return found;
end $$;

revoke all on function app.pajsk_digest_month from public, anon, authenticated;
revoke all on function public.pajsk_digest_due, public.pajsk_digest_input, public.pajsk_digest_enqueue
  from public, anon, authenticated;
grant execute on function public.pajsk_digest_due, public.pajsk_digest_input, public.pajsk_digest_enqueue
  to service_role;
