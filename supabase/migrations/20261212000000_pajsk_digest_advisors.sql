-- KokoHub — monthly PAJSK digest, part 2: each guru penasihat gets their OWN units' list.
--
-- Why: the PK digest says "12 students can move up", but the actions (mark ahli aktif,
-- assess komitmen, take attendance, send to a zon programme) are done by the advisors.
-- A list the PK must forward is a list that stalls. Each advisor now receives the
-- students of the units they advise, with the action that is theirs to take.
--
-- Pro only (names and actions are the Pro feature); opt-out per school
-- (schools.pajsk_digest_advisors). One e-mail per advisor per month; recorded in the
-- same transaction as the school's month marker, so a school is never half-sent.

alter table public.schools add column pajsk_digest_advisors boolean not null default true;
grant update (pajsk_digest_advisors) on public.schools to authenticated;   -- rows: policy schools_update (admin)

alter table public.billing_notifications drop constraint billing_notifications_kind_check;
alter table public.billing_notifications add constraint billing_notifications_kind_check check (kind in (
  'expiry_14', 'expiry_7', 'expiry_1', 'expired', 'lock_7', 'locked', 'payment_receipt',
  'pajsk_digest', 'pajsk_digest_advisor'));

-- Pro entitlement at a given instant (app.pajsk_official_allowed is at now()).
create function app.pajsk_pro_at(p_school uuid, p_now timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select s.plan in ('trial', 'pro', 'ppd') and (s.plan_expires_at is null or p_now <= s.plan_expires_at + interval '14 days')
    from public.schools s where s.id = p_school), false);
$$;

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
   where n.school_id = s.id and n.kind in ('pajsk_digest', 'pajsk_digest_advisor')
     and (n.status in ('pending', 'failed')
          or (n.status = 'sending' and n.claimed_at < p_now - interval '30 minutes'))
     and (n.created_at < p_now - interval '3 days'
          or (n.kind = 'pajsk_digest' and not s.pajsk_digest)
          or (n.kind = 'pajsk_digest_advisor' and not s.pajsk_digest_advisors));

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

-- ---------------------------------------------------------------------------
-- Due: a school is owed this month's run if the PK digest is on, or the advisor
-- digest is on and the school has Pro. `advisors` tells the builder to make them.
-- ---------------------------------------------------------------------------
drop function public.pajsk_digest_due(timestamptz, integer);
create function public.pajsk_digest_due(p_now timestamptz default now(), p_limit integer default 20)
returns table (school_id uuid, school_name text, year smallint, month text, pro boolean, advisors boolean, recipients text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Kuala_Lumpur';
begin
  if extract(hour from v_local) not between 8 and 19
     or extract(month from v_local) not between 3 and 11 then
    return;
  end if;

  return query
  select x.id, x.name, x.current_year, app.pajsk_digest_month(p_now), x.pro,
         x.pajsk_digest_advisors and x.pro, app.billing_recipients(x.id)
  from (select s.*, app.pajsk_pro_at(s.id, p_now) as pro from public.schools s) x
  where (x.pajsk_digest or (x.pajsk_digest_advisors and x.pro))
    -- locked (expired past grace) schools get renewal e-mails, not this one
    and (x.plan_expires_at is null or p_now <= x.plan_expires_at + interval '14 days')
    and not exists (
      select 1 from public.billing_notifications n
      where n.dedupe_key = 'pajsk_digest:' || x.id || ':' || app.pajsk_digest_month(p_now))
  order by x.id
  limit greatest(1, least(p_limit, 100));
end $$;

-- ---------------------------------------------------------------------------
-- Input: as before, plus the advisors of PAJSK units who can receive e-mail.
-- ---------------------------------------------------------------------------
create or replace function public.pajsk_digest_input(p_school uuid, p_year smallint) returns jsonb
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
      from public.pajsk_extras e where e.school_id = p_school and e.year = p_year), '[]'),
    'advisors', coalesce((
      select jsonb_agg(jsonb_build_object('teacherId', t.id, 'name', t.name, 'unitId', ua.unit_id) order by t.name, ua.unit_id)
      from public.unit_advisors ua
      join public.teachers t on t.id = ua.teacher_id
      join public.units u on u.id = ua.unit_id
      where ua.school_id = p_school and ua.year = p_year and u.component <> 'RS'
        and t.active and t.email is not null), '[]'));
$$;

-- ---------------------------------------------------------------------------
-- Enqueue: the school's month marker / PK digest, and one row per advisor, in one
-- transaction. Advisor recipients come from the teachers table, never the caller,
-- and only advisors of the school's PAJSK units that year qualify.
-- Returns {"recorded": false} when the month was already recorded (concurrent run).
-- ---------------------------------------------------------------------------
drop function public.pajsk_digest_enqueue(uuid, text, jsonb, text);
create function public.pajsk_digest_enqueue(
  p_school uuid, p_month text, p_payload jsonb, p_skip_reason text default null, p_advisors jsonb default '[]'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_school  public.schools;
  v_to      text[];
  v_skip    text := nullif(btrim(p_skip_reason), '');
  v_pending integer := 0;
  v_n       integer;
begin
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Bulan tidak sah: %', p_month using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or pg_column_size(p_payload) > 65536 then
    raise exception 'Kandungan laporan tidak sah.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_advisors) is distinct from 'array' or jsonb_array_length(p_advisors) > 500
     or pg_column_size(p_advisors) > 1048576 then
    raise exception 'Senarai guru penasihat tidak sah.' using errcode = '22023';
  end if;
  select * into v_school from public.schools where id = p_school;
  if not found then
    raise exception 'Sekolah tidak dijumpai.' using errcode = '23503';
  end if;

  v_to := app.billing_recipients(p_school);
  if v_skip is null and not v_school.pajsk_digest then
    v_skip := 'Laporan kepada PK dimatikan';
  elsif v_skip is null and cardinality(v_to) = 0 then
    v_skip := 'Tiada e-mel pentadbir / PK yang sah';
  end if;

  insert into public.billing_notifications (school_id, kind, dedupe_key, payload, recipients, status, last_error)
  values (p_school, 'pajsk_digest', 'pajsk_digest:' || p_school || ':' || p_month, p_payload, v_to,
          case when v_skip is null then 'pending'::public.notification_status else 'skipped' end,
          left(v_skip, 500))
  on conflict (dedupe_key) do nothing;
  if not found then
    return jsonb_build_object('recorded', false, 'pending', 0);
  end if;
  if v_skip is null then v_pending := 1; end if;

  if v_school.pajsk_digest_advisors and app.pajsk_official_allowed(p_school) then
    insert into public.billing_notifications (school_id, kind, dedupe_key, payload, recipients)
    select p_school, 'pajsk_digest_advisor', 'pajsk_digest_advisor:' || t.id || ':' || p_month,
           a.value -> 'payload', array[lower(btrim(t.email))]
    from jsonb_array_elements(p_advisors) a
    join public.teachers t on t.id::text = a.value ->> 'teacherId' and t.school_id = p_school
    where t.active and t.email is not null
      and jsonb_typeof(a.value -> 'payload') = 'object'
      and exists (select 1 from public.unit_advisors ua join public.units u on u.id = ua.unit_id
                  where ua.teacher_id = t.id and ua.year = v_school.current_year and u.component <> 'RS')
    on conflict (dedupe_key) do nothing;
    get diagnostics v_n = row_count;
    v_pending := v_pending + v_n;
  end if;

  return jsonb_build_object('recorded', true, 'pending', v_pending);
end $$;

revoke all on function app.pajsk_pro_at from public, anon, authenticated;
revoke all on function public.pajsk_digest_due, public.pajsk_digest_enqueue from public, anon, authenticated;
grant execute on function public.pajsk_digest_due, public.pajsk_digest_enqueue to service_role;
