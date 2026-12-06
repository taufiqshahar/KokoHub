-- KokoHub — billing e-mail notifications (transactional outbox).
--
-- Why an outbox: the database decides WHAT must be sent (and records it in the same
-- transaction as the payment); an Edge Function, run by pg_cron, does the SENDING.
-- A crash or provider outage never loses or duplicates an e-mail:
--   * dedupe_key is unique  → each reminder is enqueued once per expiry date
--   * claim uses SKIP LOCKED → two concurrent runs never send the same row
--   * failures retry with back-off (max 5 attempts), then stay visible to the operator
--
-- Reminder ladder (per plan_expires_at; a renewal changes the date, so the ladder restarts):
--   expiry_14 → expiry_7 → expiry_1 → expired (grace starts) → lock_7 → locked
-- Each step is sent once. If a run is missed, the next run sends the step that is due now
-- (never a backlog of stale ones). Reminders are only enqueued 08:00–19:59 Malaysia time;
-- receipts go out immediately.

create type public.notification_status as enum ('pending', 'sending', 'sent', 'failed', 'skipped');

create table public.billing_notifications (
  id          uuid primary key default gen_random_uuid(),
  school_id   uuid not null references public.schools (id) on delete cascade,
  kind        text not null check (kind in ('expiry_14', 'expiry_7', 'expiry_1', 'expired', 'lock_7', 'locked', 'payment_receipt')),
  dedupe_key  text not null unique,
  invoice_id  uuid references public.billing_invoices (id),
  expires_at  timestamptz,                -- the plan expiry a reminder is about
  payload     jsonb not null default '{}',
  recipients  text[] not null,
  status      public.notification_status not null default 'pending',
  attempts    smallint not null default 0,
  last_error  text,
  provider_id text,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  sent_at     timestamptz
);
create index billing_notifications_queue_idx on public.billing_notifications (created_at)
  where status in ('pending', 'sending', 'failed');
create index billing_notifications_school_idx on public.billing_notifications (school_id, created_at desc);

alter table public.billing_notifications enable row level security;
create policy billing_notifications_operator on public.billing_notifications for select to authenticated
  using (app.is_platform_admin());
revoke all on public.billing_notifications from anon, authenticated;
grant select on public.billing_notifications to authenticated;

-- Billing contacts of a school: admins and PK (the people who can approve payment).
create function app.billing_recipients(p_school uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct lower(btrim(t.email)) order by lower(btrim(t.email))), '{}')
  from public.school_members m
  join public.teachers t on t.id = m.teacher_id
  where m.school_id = p_school and m.role in ('admin', 'pk')
    and t.email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$';
$$;

-- ---------------------------------------------------------------------------
-- Receipt: enqueued in the same transaction that marks the invoice paid.
-- ---------------------------------------------------------------------------
create function app.enqueue_payment_receipt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_to text[];
begin
  v_to := array(
    select distinct e from unnest(array_append(app.billing_recipients(new.school_id), lower(new.bill_to_email))) e
    where e is not null order by 1);
  insert into public.billing_notifications (school_id, kind, dedupe_key, invoice_id, payload, recipients)
  select new.school_id, 'payment_receipt', 'receipt:' || new.id, new.id,
         jsonb_build_object(
           'school_name', s.name, 'invoice_number', new.number, 'description', new.description,
           'total_cents', new.total_cents, 'paid_at', new.paid_at, 'coverage_end', new.coverage_end,
           'method', new.method),
         v_to
  from public.schools s where s.id = new.school_id
  on conflict (dedupe_key) do nothing;
  return null;
end $$;
create trigger billing_invoices_receipt after update of status on public.billing_invoices
  for each row when (new.status = 'paid' and old.status is distinct from 'paid')
  execute function app.enqueue_payment_receipt();

-- ---------------------------------------------------------------------------
-- Reminders (service role; run by the billing-notify function)
-- ---------------------------------------------------------------------------
create function public.billing_enqueue_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  -- Nobody wants a payment reminder at 3 a.m.
  if extract(hour from p_now at time zone 'Asia/Kuala_Lumpur') not between 8 and 19 then
    return 0;
  end if;

  with s as (
    select sc.id, sc.name, sc.plan, sc.current_year, sc.plan_expires_at as exp,
           sc.plan_expires_at - p_now as to_exp,
           sc.plan_expires_at + interval '14 days' - p_now as to_lock
    from public.schools sc
    where sc.plan_expires_at is not null
      -- recent history only: a newly deployed system must not e-mail long-gone schools
      and sc.plan_expires_at > p_now - interval '44 days'
  ), k as (
    select s.*,
      case
        when to_exp > interval '14 days' then null
        when to_exp > interval '7 days'  then 'expiry_14'
        when to_exp > interval '1 day'   then 'expiry_7'
        when to_exp > interval '0'       then 'expiry_1'
        when to_lock > interval '7 days' then 'expired'
        when to_lock > interval '0'      then 'lock_7'
        else 'locked'
      end as kind
    from s
  ), r as (
    select k.*, app.billing_recipients(k.id) as rcpt
    from k where k.kind is not null
  )
  insert into public.billing_notifications
    (school_id, kind, dedupe_key, expires_at, payload, recipients, status, last_error)
  select r.id, r.kind,
         r.kind || ':' || r.id || ':' || to_char(r.exp at time zone 'UTC', 'YYYYMMDDHH24MISS'),
         r.exp,
         jsonb_build_object(
           'school_name', r.name, 'plan', r.plan, 'year', r.current_year,
           'expires_at', r.exp, 'lock_at', r.exp + interval '14 days',
           'days_left', greatest(0, ceil(extract(epoch from r.to_exp) / 86400))::int,
           'days_to_lock', greatest(0, ceil(extract(epoch from r.to_lock) / 86400))::int,
           -- proof of value in the e-mail: what the school has built in KokoHub this year
           'meetings', (select count(*) from public.meetings mt where mt.school_id = r.id and mt.year = r.current_year),
           'programs', (select count(*) from public.programs pg where pg.school_id = r.id and pg.year = r.current_year)),
         r.rcpt,
         case when cardinality(r.rcpt) = 0 then 'skipped'::public.notification_status else 'pending' end,
         case when cardinality(r.rcpt) = 0 then 'Tiada e-mel pentadbir / PK yang sah' end
  from r
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create function public.billing_claim_notifications(p_limit integer default 50, p_now timestamptz default now())
returns setof public.billing_notifications
language plpgsql security definer set search_path = '' as $$
begin
  -- A reminder about an expiry date that has since changed (renewed) is obsolete.
  update public.billing_notifications n
     set status = 'skipped', last_error = 'Langganan telah berubah sebelum e-mel dihantar'
    from public.schools s
   where n.school_id = s.id and n.kind <> 'payment_receipt'
     and (n.status in ('pending', 'failed')
          or (n.status = 'sending' and n.claimed_at < p_now - interval '30 minutes'))  -- never one mid-send
     and n.expires_at is distinct from s.plan_expires_at;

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

create function public.billing_complete_notification(
  p_id uuid, p_ok boolean, p_error text default null, p_provider_id text default null
) returns void
language sql security definer set search_path = '' as $$
  update public.billing_notifications
     set status = case when p_ok then 'sent'::public.notification_status else 'failed' end,
         sent_at = case when p_ok then now() end,
         last_error = case when p_ok then null else left(p_error, 500) end,
         provider_id = p_provider_id
   where id = p_id and status = 'sending';
$$;

revoke all on function app.billing_recipients, app.enqueue_payment_receipt from public, anon, authenticated;
revoke all on function public.billing_enqueue_reminders, public.billing_claim_notifications,
  public.billing_complete_notification from public, anon, authenticated;
grant execute on function public.billing_enqueue_reminders, public.billing_claim_notifications,
  public.billing_complete_notification to service_role;
